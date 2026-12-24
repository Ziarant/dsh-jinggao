/**
 * Markdown 成稿清洗器。
 * 只改可见的成稿文字、YAML 里的生成器字段和内部注释；代码围栏与行内代码原样保留。
 */

import { applyEdits, isEffectivelyEmpty, planText } from './plan.js'
import { isMetaHeading, isStrictProcessHeading, normalizeForMatch, normalizeText } from './rules.js'

const FRONTMATTER_META_KEY = /^\s*(?:generator|generated_by|generatedBy|ai_generated|aiGenerated|ai_model|aiModel|model|prompt|draft|status|watermark|tool|application)\s*:\s*(.*)$/iu
const FRONTMATTER_ALWAYS_REMOVE = /^\s*(?:generator|generated_by|generatedBy|ai_generated|aiGenerated|ai_model|aiModel|prompt|watermark|tool)\s*:/iu
const FRONTMATTER_DRAFT_VALUE = /(?:draft|wip|草稿|初稿|过程稿|工作稿|ai|人工智能|gpt|claude|gemini|deepseek|python-docx|openpyxl|python-pptx|libreoffice|pandoc)/iu
const HELPER_HEADING = /^(?:使用说明|使用方法|操作说明|操作指引|操作步骤|编辑说明|编辑提示|阅读说明|下载说明|交付说明|文件说明|生成说明|AI\s*(?:生成)?(?:说明|提示|声明)|使用提示|修改说明|审核提示|校对提示|version notes|how to use(?: this (?:file|document|template))?|usage (?:notes|guide|instructions)|editing (?:notes|instructions|tips)|delivery notes|generation notes|ai (?:notice|disclosure|generation notes))\s*[：:]?$/iu
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/
const HORIZONTAL_RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/u

/**
 * 用同长度占位符遮住行内代码，保证删除区间偏移不变。
 * @param {string} text - 一行文本。
 * @returns {{masked:string, spans:{start:number,end:number,original:string}[]}} 遮罩结果。
 */
function maskInlineCode(text) {
  const spans = []
  const masked = text.replace(/(`+)([^`\n]|[^`\n][\s\S]*?[^`\n])?\1/g, (whole, _ticks, _body, offset) => {
    spans.push({ start: offset, end: offset + whole.length, original: whole })
    return '\uE000'.repeat(whole.length)
  })
  return { masked, spans }
}

/**
 * 对一段文本执行句子级清洗，并恢复行内代码。
 * @param {string} text - 原文本。
 * @param {{metaHeadings?:boolean}} [options] - 选项。
 * @returns {{cleaned:string, findings:Array<object>, removed:boolean, empty:boolean}} 结果。
 */
export function cleanInlineText(text, options = {}) {
  const { masked, spans } = maskInlineCode(String(text ?? ''))
  const plan = planText(masked, options)
  let cleaned = applyEdits(masked, plan.edits)
  for (const span of spans) {
    cleaned = cleaned.slice(0, span.start) + span.original + cleaned.slice(span.end)
  }
  cleaned = normalizeText(cleaned)
  return {
    cleaned,
    findings: plan.findings,
    removed: plan.edits.length > 0,
    empty: isEffectivelyEmpty(cleaned),
  }
}

/**
 * 去掉 YAML front matter 里的生成器/草稿字段。
 * @param {string[]} lines - 原始行。
 * @param {Array<object>} findings - 发现项收集器。
 * @returns {string[]} 处理后的行。
 */
function cleanFrontMatter(lines, findings) {
  if (lines[0]?.trim() !== '---') return lines
  let close = -1
  for (let i = 1; i < Math.min(lines.length, 80); i += 1) {
    if (lines[i].trim() === '---' || lines[i].trim() === '...') {
      close = i
      break
    }
  }
  if (close < 0) return lines
  const kept = []
  for (let i = 1; i < close; i += 1) {
    const line = lines[i]
    const meta = FRONTMATTER_META_KEY.exec(line)
    if (meta !== null && (FRONTMATTER_ALWAYS_REMOVE.test(line) || FRONTMATTER_DRAFT_VALUE.test(meta[1]))) {
      findings.push({
        severity: 'removed',
        code: 'frontmatter-meta',
        category: 'metadata',
        message: 'YAML 生成器/草稿字段',
        before: line.trim(),
        location: `第 ${i + 1} 行`,
      })
      continue
    }
    kept.push(line)
  }
  if (kept.every((line) => line.trim() === '')) {
    return lines.slice(close + 1)
  }
  return ['---', ...kept, '---', ...lines.slice(close + 1)]
}

/**
 * 标记围栏代码行（含围栏本身）。未闭合围栏按到文末处理。
 * @param {string[]} lines - 行。
 * @returns {boolean[]} 每行是否在代码区。
 */
function fenceMap(lines) {
  const map = new Array(lines.length).fill(false)
  let fence = null
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[i])
    if (fence === null) {
      if (m !== null) {
        fence = { char: m[1][0], length: m[1].length }
        map[i] = true
      }
      continue
    }
    map[i] = true
    if (m !== null && m[1][0] === fence.char && m[1].length >= fence.length && lines[i].trim() === m[1]) fence = null
  }
  return map
}

/**
 * 识别 ATX / Setext 标题。
 * @param {string[]} lines - 行。
 * @param {number} i - 起始行。
 * @param {boolean[]} fenced - 围栏标记。
 * @returns {{level:number,text:string,end:number}|undefined} 标题信息。
 */
function headingAt(lines, i, fenced) {
  if (fenced[i]) return undefined
  const line = lines[i]
  const atx = /^\s{0,3}(#{1,6})(?:[ \t]+|$)(.*?)(?:[ \t]+#+[ \t]*)?$/u.exec(line)
  if (atx !== null) return { level: atx[1].length, text: atx[2].trim(), end: i }
  if (i + 1 < lines.length && !fenced[i + 1] && /^\s{0,3}(?:=+|-+)\s*$/.test(lines[i + 1]) && line.trim() !== '' && !/^\s*(?:[-*+>|]|\d+[.)])\s*/.test(line)) {
    return { level: lines[i + 1].trim().startsWith('=') ? 1 : 2, text: line.trim(), end: i + 1 }
  }
  return undefined
}

/**
 * 去掉列表/引用前缀。
 * @param {string} line - 行。
 * @returns {{prefix:string, body:string}} 前缀与正文。
 */
function stripListPrefix(line) {
  const m = /^(\s{0,3}(?:(?:>\s*)*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)、]\s+)?)([\s\S]*)$/u.exec(line)
  return m === null ? { prefix: '', body: line } : { prefix: m[1], body: m[2] }
}

/**
 * 处理普通文本行（非标题、非表格、非水平线）。
 * @param {string} line - 行。
 * @param {{location:string, findings:Array<object>}} ctx - 上下文。
 * @returns {string|null} 新行；null 表示整行删除。
 */
function cleanTextLine(line, ctx) {
  const { prefix, body } = stripListPrefix(line)
  const result = cleanInlineText(body)
  for (const finding of result.findings) ctx.findings.push({ ...finding, location: ctx.location })
  if (!result.removed) return line
  if (result.empty) return null
  return prefix + result.cleaned
}

/**
 * 处理 Markdown 表格行。
 * @param {string} line - 行。
 * @param {{location:string, findings:Array<object>}} ctx - 上下文。
 * @returns {string|null} 新行或 null。
 */
function cleanTableRow(line, ctx) {
  const raw = line.trim()
  const leading = /^\s*\|/.test(line)
  const trailing = /\|\s*$/.test(line)
  const body = raw.replace(/^\|/, '').replace(/\|$/, '')
  const parts = body.split('|')
  const nextParts = []
  let changed = false
  let originalHadContent = false
  let stillHasContent = false
  for (const part of parts) {
    if (part.trim() !== '') originalHadContent = true
    const r = cleanInlineText(part)
    for (const finding of r.findings) ctx.findings.push({ ...finding, location: ctx.location })
    if (r.removed) changed = true
    const cell = r.removed ? r.cleaned : part.trim()
    if (!isEffectivelyEmpty(cell)) stillHasContent = true
    nextParts.push(cell)
  }
  if (!changed) return line
  if (originalHadContent && !stillHasContent) return null
  return `${leading ? '| ' : ''}${nextParts.join(' | ')}${trailing ? ' |' : ''}`
}

/**
 * 清洗 Markdown。
 * @param {string} input - 原文。
 * @param {{placeholderSeverity?:'blocker'|'warning'}} [options] - 选项。
 * @returns {{text:string, changed:boolean, findings:Array<object>}} 结果。
 */
export function cleanMarkdown(input, options = {}) {
  const findings = []
  let text = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  // 注释：条件注释与 SPDX/版权头保留，其余内部注释不进成稿。
  text = text.replace(/<!--[\s\S]*?-->/g, (whole, offset) => {
    if (/^<!--\s*\[if\b/i.test(whole) || /\bSPDX-License-Identifier\b|Copyright\s*(?:\(c\)|©)|©\s*\d{4}/i.test(whole)) return whole
    findings.push({
      severity: 'removed',
      code: 'html-comment',
      category: 'comment',
      message: 'Markdown 内部注释',
      before: whole.replace(/\s+/g, ' ').slice(0, 160),
      location: `字符 ${offset + 1}`,
    })
    return ''
  })
  let lines = text.split('\n')
  lines = cleanFrontMatter(lines, findings)
  const fenced = fenceMap(lines)
  // 只有“含分隔行（| --- | --- |）的连续管道行块”才是 Markdown 表格。
  // 不能只因为一行里出现 | 就按表格拆列，否则“对应反馈：… | 编制日期：…”会被拆成两格。
  const tableLine = new Array(lines.length).fill(false)
  for (let i = 0; i < lines.length; i += 1) {
    if (fenced[i] || tableLine[i] || !lines[i].includes('|') || lines[i].trim() === '') continue
    let end = i
    while (end + 1 < lines.length && !fenced[end + 1] && lines[end + 1].includes('|') && lines[end + 1].trim() !== '') end += 1
    let hasSeparator = false
    for (let j = i; j <= end; j += 1) {
      if (TABLE_SEPARATOR.test(lines[j])) {
        hasSeparator = true
        break
      }
    }
    if (hasSeparator) {
      for (let j = i; j <= end; j += 1) tableLine[j] = true
    }
    i = end
  }

  // 先标记整节都是“关于本文件”的过程说明；有实质业务内容的小节绝不动标题。
  const removed = new Set()
  const noteRemovedSection = new Map()
  for (let i = 0; i < lines.length; i += 1) {
    if (removed.has(i)) continue
    const heading = headingAt(lines, i, fenced)
    if (heading === undefined) continue
    const strictProcess = isStrictProcessHeading(heading.text)
    const helper = strictProcess || isMetaHeading(heading.text) || HELPER_HEADING.test(normalizeForMatch(heading.text))
    if (!helper) continue
    let sectionEnd = lines.length
    for (let j = heading.end + 1; j < lines.length; j += 1) {
      if (removed.has(j)) continue
      const next = headingAt(lines, j, fenced)
      if (next !== undefined && next.level <= heading.level) {
        sectionEnd = j
        break
      }
    }
    // “文件定位/编制说明/修订说明”等标题只用于交代编写过程：无需逐句判断，整节删除。
    if (strictProcess) {
      noteRemovedSection.set(i, { heading, sectionEnd, headingOnly: false, strict: true })
      for (let j = i; j < sectionEnd; j += 1) removed.add(j)
      continue
    }
    let allResidue = true
    let hasRemoved = false
    let firstContent = null
    for (let j = heading.end + 1; j < sectionEnd; j += 1) {
      if (fenced[j]) {
        allResidue = false
        if (firstContent === null) firstContent = 'substantive'
        continue
      }
      const line = lines[j]
      if (line.trim() === '' || headingAt(lines, j, fenced) !== undefined) continue
      if (TABLE_SEPARATOR.test(line)) continue
      if (tableLine[j]) {
        const probe = []
        const candidate = cleanTableRow(line, { location: '', findings: probe })
        if (candidate === null && probe.some((f) => f.severity === 'removed')) {
          hasRemoved = true
          if (firstContent === null) firstContent = 'removed'
          continue
        }
        allResidue = false
        if (firstContent === null) firstContent = 'substantive'
        continue
      }
      const r = cleanInlineText(stripListPrefix(line).body)
      if (r.findings.some((f) => f.severity === 'blocker')) {
        allResidue = false
        if (firstContent === null) firstContent = 'substantive'
        continue
      }
      if (r.empty && r.removed) {
        hasRemoved = true
        if (firstContent === null) firstContent = 'removed'
        continue
      }
      allResidue = false
      if (firstContent === null) firstContent = 'substantive'
    }
    // 整节都只有过程话术（或没有正文）：整节移除。
    if (allResidue && (hasRemoved || firstContent === null)) {
      noteRemovedSection.set(i, { heading, sectionEnd, headingOnly: false })
      for (let j = i; j < sectionEnd; j += 1) removed.add(j)
    } else if (firstContent === 'removed') {
      // 小节开头紧跟的就是被清掉的过程话术：这是过程说明标题，删标题但保留后面的业务正文。
      noteRemovedSection.set(i, { heading, sectionEnd: heading.end + 1, headingOnly: true })
      for (let j = i; j <= heading.end; j += 1) removed.add(j)
    }
  }

  // 空的孤立过程标题（后面没有正文）也删掉。
  for (let i = 0; i < lines.length; i += 1) {
    if (removed.has(i)) continue
    const heading = headingAt(lines, i, fenced)
    if (heading === undefined) continue
    if (!(isMetaHeading(heading.text) || HELPER_HEADING.test(normalizeForMatch(heading.text)))) continue
    let nextNonBlank = heading.end + 1
    while (nextNonBlank < lines.length && lines[nextNonBlank].trim() === '') nextNonBlank += 1
    if (nextNonBlank >= lines.length || /^\s{0,3}#{1,6}(?:\s|$)/.test(lines[nextNonBlank])) {
      for (let j = i; j <= heading.end; j += 1) removed.add(j)
    }
  }

  const out = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const location = `第 ${i + 1} 行`
    if (removed.has(i)) {
      const section = noteRemovedSection.get(i)
      if (section !== undefined) {
        findings.push({
          severity: 'removed',
          code: section.headingOnly ? 'orphan-meta-heading' : 'meta-heading-section',
          category: 'meta-heading',
          message: section.strict ? '“文件定位/编制说明”类过程小节整体移除' : (section.headingOnly ? '正文是过程话术的空壳标题' : '只含过程说明的小节整体移除'),
          before: `${section.heading.text}${section.strict === true || (section.headingOnly === false && section.sectionEnd > section.heading.end + 1) ? '（含说明正文）' : ''}`,
          location,
        })
        for (let j = i + 1; j < section.sectionEnd; j += 1) {
          if (lines[j].trim() === '' || fenced[j] || headingAt(lines, j, fenced) !== undefined) continue
          const probe = []
          cleanTextLine(lines[j], { location: `第 ${j + 1} 行`, findings: probe })
          findings.push(...probe)
        }
      } else if (i === 0 || removed.has(i - 1) === false) {
        // 孤立标题。
        findings.push({
          severity: 'removed',
          code: 'orphan-meta-heading',
          category: 'meta-heading',
          message: '没有正文的过程说明标题',
          before: line.trim(),
          location,
        })
      }
      continue
    }
    if (fenced[i]) {
      out.push(line)
      continue
    }
    if (line.trim() === '') {
      out.push('')
      continue
    }
    const heading = headingAt(lines, i, fenced)
    if (heading !== undefined) {
      // 当前行是标题（ATX 或 Setext 的上行）。
      if (heading.end === i) {
        const m = /^(\s{0,3}#{1,6})(?:[ \t]+|$)(.*?)(?:[ \t]+#+[ \t]*)?$/u.exec(line)
        const r = cleanInlineText(m?.[2] ?? heading.text)
        for (const finding of r.findings) findings.push({ ...finding, location })
        if (r.removed && r.empty) continue
        if (r.removed && m !== null) {
          out.push(`${m[1]} ${r.cleaned}`.trimEnd())
        } else {
          out.push(line)
        }
      } else {
        // Setext 标题：只清洗文字，下划线下一轮原样保留。
        const r = cleanInlineText(heading.text)
        for (const finding of r.findings) findings.push({ ...finding, location })
        if (r.removed && r.empty) {
          // 标题清空：跳过文字与下划线。
          i = heading.end
          continue
        }
        out.push(r.removed ? r.cleaned : line)
      }
      continue
    }
    if (HORIZONTAL_RULE.test(line)) {
      out.push(line)
      continue
    }
    if (TABLE_SEPARATOR.test(line)) {
      out.push(line)
      continue
    }
    if (tableLine[i]) {
      const isHeader = i + 1 < lines.length && TABLE_SEPARATOR.test(lines[i + 1])
      const cleaned = cleanTableRow(line, { location, findings })
      if (cleaned === null && !isHeader) continue
      out.push(cleaned === null ? line : cleaned)
      continue
    }
    const cleaned = cleanTextLine(line, { location, findings })
    if (cleaned !== null) out.push(cleaned)
  }

  // 压缩空行，去掉末尾空行；只留一个结尾换行。
  const compact = []
  for (const line of out) {
    if (line.trim() === '' && (compact.length === 0 || compact[compact.length - 1] === '')) continue
    compact.push(line.replace(/[ \t]+$/g, ''))
  }
  while (compact.length > 0 && compact[compact.length - 1] === '') compact.pop()
  const result = compact.length === 0 ? '' : `${compact.join('\n')}\n`
  return { text: result, changed: result !== String(input ?? ''), findings }
}
