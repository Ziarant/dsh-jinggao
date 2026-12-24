/**
 * Word / PowerPoint / Excel 成稿清洗器。
 *
 * 直接重写 OOXML 包：
 * - 不改动段落/形状/单元格结构，只按字符区间从 <w:t>/<a:t>/<t> 的 run 中删句，保留 run 样式；
 * - 清理作者、生成库、Application/AppVersion、模板缩略图等交付元数据；
 * - 批注、修订、演讲者备注、隐藏工作表属于“对外风险”，只报告并阻断严格交付，不擅自破坏文档结构。
 */

import { applyEdits, planText } from './plan.js'
import { isMetaHeading } from './rules.js'
import { readZip, writeZip } from './zip.js'

const GENERATOR_HINT = /(?:python-docx|python-pptx|openpyxl|xlsxwriter|libreoffice|openoffice|aspose|pandoc|powered\s+by|generated\s+by|created\s+by|AI[- ]?generated|ChatGPT|Claude|Gemini|DeepSeek|人工智能|大模型|\bAI\b|草稿|初稿|过程稿|draft|work-in-progress|\bWIP\b)/iu
const DRAFT_STATUS = /^(?:draft|草稿|初稿|过程稿|工作稿|wip|in review|review|内部稿|未完成|待审)/iu

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decodeXml(value) {
  return String(value ?? '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (whole, hex, dec, name) => {
    if (hex !== undefined) {
      const cp = Number.parseInt(hex, 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : whole
    }
    if (dec !== undefined) {
      const cp = Number.parseInt(dec, 10)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : whole
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[String(name).toLowerCase()] ?? whole
  })
}

function encodeXml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function getXml(entries, name) {
  const entry = entries.get(name)
  return entry === undefined ? undefined : entry.data.toString('utf8').replace(/^\uFEFF/, '')
}

function setXml(entries, name, text, ctx) {
  const entry = entries.get(name)
  if (entry === undefined) return false
  const previous = entry.data.toString('utf8').replace(/^\uFEFF/, '')
  if (previous === text) return false
  entries.set(name, { ...entry, data: Buffer.from(text, 'utf8') })
  ctx.changed = true
  return true
}

/**
 * 找出 XML 里某标签的成对区间，正确处理同名嵌套标签。
 * @param {string} xml - XML 文本。
 * @param {string} tag - 带前缀的标签名，例如 w:p / a:p / si。
 * @returns {Array<{openStart:number,openEnd:number,closeStart:number,closeEnd:number}>} 配对列表（按 openStart 升序）。
 */
function findPairs(xml, tag) {
  const re = new RegExp(`<(/?)${escapeRegExp(tag)}(?=[\\s>/])([^>]*)>`, 'g')
  const stack = []
  const pairs = []
  let m
  while ((m = re.exec(xml)) !== null) {
    if (/\/\s*>$/.test(m[0])) continue
    if (m[1] === '/') {
      const open = stack.pop()
      if (open !== undefined) {
        pairs.push({ openStart: open.openStart, openEnd: open.openEnd, closeStart: m.index, closeEnd: re.lastIndex })
      }
    } else {
      stack.push({ openStart: m.index, openEnd: re.lastIndex })
    }
  }
  return pairs
}

/**
 * 对单个块（段落/共享字符串）内的所有文本 run 执行删句，并保持 run 结构。
 * @param {string} innerXml - 块内部 XML。
 * @param {string} runTag - 文本 run 标签，例如 w:t / a:t / t。
 * @returns {{innerXml:string, findings:Array<object>, changed:boolean, text:string, cleanedText:string}} 结果。
 */
function cleanRunBlock(innerXml, runTag) {
  const re = new RegExp(`<${escapeRegExp(runTag)}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapeRegExp(runTag)}>`, 'g')
  const runs = []
  let m
  while ((m = re.exec(innerXml)) !== null) {
    const openEnd = innerXml.indexOf('>', m.index) + 1
    const text = decodeXml(m[1])
    runs.push({
      fullStart: m.index,
      fullEnd: re.lastIndex,
      innerStart: openEnd,
      innerEnd: openEnd + m[1].length,
      text,
      offset: 0,
    })
  }
  let cursor = 0
  for (const run of runs) {
    run.offset = cursor
    cursor += run.text.length
  }
  const fullText = runs.map((run) => run.text).join('')
  const plan = planText(fullText, { metaHeadings: false })
  if (plan.edits.length === 0) {
    return { innerXml, findings: plan.findings, changed: false, text: fullText, cleanedText: fullText }
  }
  const editsAsc = [...plan.edits].sort((a, b) => a.start - b.start)
  const replacements = []
  for (const run of runs) {
    const runStart = run.offset
    const runEnd = runStart + run.text.length
    let next = run.text
    for (let k = editsAsc.length - 1; k >= 0; k -= 1) {
      const edit = editsAsc[k]
      const from = Math.max(edit.start, runStart)
      const to = Math.min(edit.end, runEnd)
      if (to <= from) continue
      next = next.slice(0, from - runStart) + next.slice(to - runStart)
    }
    if (next !== run.text) {
      replacements.push({
        start: run.fullStart,
        end: run.fullEnd,
        text: `<${runTag} xml:space="preserve">${encodeXml(next)}</${runTag}>`,
      })
    }
  }
  let out = innerXml
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, replacement.start) + replacement.text + out.slice(replacement.end)
  }
  return {
    innerXml: out,
    findings: plan.findings,
    changed: replacements.length > 0,
    text: fullText,
    cleanedText: applyEdits(fullText, plan.edits),
  }
}

/**
 * 删掉块内所有文本 run 的文字（保留段落和属性）。
 * @param {string} innerXml - 块内部 XML。
 * @param {string} runTag - 文本 run 标签。
 * @returns {string} 清空文字后的内部 XML。
 */
function stripRunsText(innerXml, runTag) {
  const re = new RegExp(`(<${escapeRegExp(runTag)}(?:\\s[^>]*)?>)([\\s\\S]*?)(<\\/${escapeRegExp(runTag)}>)`, 'g')
  return innerXml.replace(re, '$1$3')
}

/** 是否含图片/图形/嵌入对象；这种块即使没有文字也不能整块删。 */
function hasGraphic(xml) {
  return /<w:(?:drawing|pict|object)\b|<v:imagedata\b|<a:blip\b|<pic:pic\b/i.test(xml)
}

/**
 * 删除“文件定位/编制说明”等单格提示框（Word 里常被做成一格带底色的表格）。
 * 只处理顶层、无嵌套表格、无图片的单行单列表格；正文第一段必须是过程说明类标题。
 * @param {string} xml - 部件 XML。
 * @param {Array<object>} findings - 发现项收集器。
 * @param {string} locationPrefix - 部件名。
 * @returns {string} 新 XML。
 */
function removeMetaCalloutTables(xml, findings, locationPrefix) {
  let out = xml
  for (let pass = 0; pass < 8; pass += 1) {
    const tables = findPairs(out, 'w:tbl')
    const candidates = []
    for (const table of tables) {
      // 只处理顶层表格，避免把表格里的表格删掉后让父单元格失去段落。
      if (tables.some((other) => other.openStart < table.openStart && other.closeEnd > table.closeEnd)) continue
      const inner = out.slice(table.openEnd, table.closeStart)
      if (/<w:tbl\b/i.test(inner) || hasGraphic(inner)) continue
      if (findPairs(inner, 'w:tr').length !== 1 || findPairs(inner, 'w:tc').length !== 1) continue
      const paragraphs = findPairs(inner, 'w:p')
        .map((p) => textFromXml(inner.slice(p.openEnd, p.closeStart), 'w:t').trim())
        .filter((text) => text !== '')
      if (paragraphs.length === 0 || !isMetaHeading(paragraphs[0])) continue
      candidates.push({ ...table, before: paragraphs.join(' ').slice(0, 180) })
    }
    if (candidates.length === 0) break
    for (const item of candidates.sort((a, b) => b.openStart - a.openStart)) {
      out = out.slice(0, item.openStart) + out.slice(item.closeEnd)
      findings.push({
        severity: 'removed',
        code: 'meta-callout-table',
        category: 'meta-heading',
        message: '“文件定位/编制说明”类单格提示框整体移除',
        before: item.before,
        location: `${locationPrefix} · 提示框`,
      })
    }
  }
  return out
}

/**
 * 删除已清空且不含图片/对象的顶层表格（提示框被清空后不留下空边框/底色）。
 * @param {string} xml - 部件 XML。
 * @returns {string} 新 XML。
 */
function dropEmptyTables(xml) {
  let out = xml
  for (let pass = 0; pass < 8; pass += 1) {
    const tables = findPairs(out, 'w:tbl')
    const candidates = []
    for (const table of tables) {
      if (tables.some((other) => other.openStart < table.openStart && other.closeEnd > table.closeEnd)) continue
      const inner = out.slice(table.openEnd, table.closeStart)
      if (inner.includes('<w:tbl')) continue
      if (hasGraphic(inner)) continue
      if (textFromXml(inner, 'w:t').trim() !== '') continue
      candidates.push(table)
    }
    if (candidates.length === 0) break
    for (const item of candidates.sort((a, b) => b.openStart - a.openStart)) {
      out = out.slice(0, item.openStart) + out.slice(item.closeEnd)
    }
  }
  return out
}

/**
 * 清洗一种块标签（如 w:p、a:p、si、is）。
 * @param {string} xml - XML 文本。
 * @param {string} blockTag - 块标签。
 * @param {string} runTag - 文本 run 标签。
 * @param {{orphanHeadings?:boolean, locationPrefix:string}} options - 选项。
 * @param {Array<object>} findings - 发现项收集器。
 * @returns {string} 新 XML。
 */
function cleanLeafBlocks(xml, blockTag, runTag, options, findings) {
  const pairs = findPairs(xml, blockTag)
  const tablePairs = blockTag === 'w:p' ? findPairs(xml, 'w:tbl') : []
  const insideTable = (pair) => tablePairs.some((table) => pair.openStart > table.openStart && pair.closeEnd < table.closeEnd)
  const records = []
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i]
    // 只处理叶子块：含同名嵌套块的父块交给子块处理，避免区间重叠破坏 XML。
    if (i + 1 < pairs.length && pairs[i + 1].openStart < pair.closeStart) continue
    const inner = xml.slice(pair.openEnd, pair.closeStart)
    const styleMatch = blockTag === 'w:p' ? /<w:pStyle\b[^>]*\bw:val\s*=\s*["']([^"']+)["']/i.exec(inner) : null
    const outlineMatch = blockTag === 'w:p' ? /<w:outlineLvl\b[^>]*\bw:val\s*=\s*["'](\d+)["']/i.exec(inner) : null
    const style = styleMatch?.[1] ?? ''
    const headingMatch = /(?:heading|标题)\s*(\d)/i.exec(style)
    let headingLevel = headingMatch !== null ? Number(headingMatch[1]) : (outlineMatch !== null ? Number(outlineMatch[1]) + 1 : null)
    if (headingLevel === null && /^(?:title|标题)$/i.test(style)) headingLevel = 1
    const result = cleanRunBlock(inner, runTag)
    const isHeadingText = options.orphanHeadings === true && isMetaHeading(result.text)
    if (isHeadingText && headingLevel === null) headingLevel = 0
    records.push({
      pair,
      inner,
      original: {...result},
      innerXml: result.innerXml,
      changed: result.changed,
      text: result.text,
      cleanedText: result.cleanedText,
      headingLevel,
      isMetaHeading: isHeadingText,
      insideTable: insideTable(pair),
    })
  }

  // 过程说明标题后面若已没有实质正文，标题也一起清空；有业务内容的小节不受影响。
  if (options.orphanHeadings === true) {
    for (let i = 0; i < records.length; i += 1) {
      const record = records[i]
      if (!record.isMetaHeading) continue
      let orphan = true
      for (let j = i + 1; j < records.length; j += 1) {
        const next = records[j]
        if (next.headingLevel !== null && (record.headingLevel === 0 || next.headingLevel <= record.headingLevel)) break
        // 空段落不参与判断；只看标题后的第一段有内容的正文。
        if (next.text.trim() === '') continue
        // 第一段有内容的正文若是刚被清空的过程话术，说明标题本来就是这些说明的壳：删标题，保留之后的业务正文。
        if (next.changed && next.cleanedText.trim() === '') {
          orphan = true
        } else {
          orphan = false
        }
        break
      }
      if (!orphan) continue
      record.innerXml = stripRunsText(record.inner, runTag)
      record.cleanedText = ''
      record.changed = true
      record.orphan = true
    }
  }

  let out = xml
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i]
    const location = `${options.locationPrefix} · 第 ${i + 1} 段`
    for (const finding of record.original.findings) findings.push({ ...finding, location })
    if (record.orphan) {
      findings.push({
        severity: 'removed',
        code: 'orphan-meta-heading',
        category: 'meta-heading',
        message: '没有正文的过程说明标题',
        before: record.text.trim(),
        location,
      })
    }
  }
  for (const record of records) {
    // 非表格段落若正文被完全清空，整段移除，避免留下空行；表格单元格保留空段落以维持结构。
    record.removeWhole = blockTag === 'w:p' && !record.insideTable
      && record.text.trim() !== ''
      && record.cleanedText.trim() === ''
      && !hasGraphic(record.innerXml)
  }
  for (const record of [...records].sort((a, b) => b.pair.openStart - a.pair.openStart)) {
    if (!record.changed) continue
    if (record.removeWhole) {
      out = out.slice(0, record.pair.openStart) + out.slice(record.pair.closeEnd)
    } else {
      out = out.slice(0, record.pair.openEnd) + record.innerXml + out.slice(record.pair.closeStart)
    }
  }
  return out
}

/** 从一个 XML 片段里拼出所有指定 run 的文字。 */
function textFromXml(xml, runTag) {
  const re = new RegExp(`<${escapeRegExp(runTag)}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapeRegExp(runTag)}>`, 'g')
  const parts = []
  let m
  while ((m = re.exec(xml)) !== null) parts.push(decodeXml(m[1]))
  return parts.join(' ')
}

/** 记录一个阻断/警告项。 */
function risk(ctx, code, message, before, location) {
  ctx.findings.push({
    severity: ctx.strict ? 'blocker' : 'warning',
    code,
    category: 'delivery-risk',
    message,
    before: String(before ?? '').replace(/\s+/g, ' ').slice(0, 180),
    location,
  })
}

/** 清理 docProps/core.xml 的作者/说明/状态字段。 */
function cleanCoreProperties(entries, ctx) {
  const name = 'docProps/core.xml'
  let xml = getXml(entries, name)
  if (xml === undefined) return
  const before = xml
  const clearAuthor = (tag) => {
    const re = new RegExp(`(<${tag}(?:\\s[^>]*)?>)([\\s\\S]*?)(<\\/${tag}>)`)
    const m = re.exec(xml)
    if (m === null) return
    const current = decodeXml(m[2]).trim()
    if (current !== '' && current !== ctx.author) {
      ctx.findings.push({
        severity: 'removed',
        code: 'document-author',
        category: 'metadata',
        message: ctx.author === '' ? '作者/最后修改者信息（对外版默认清空）' : '作者字段（按配置写入）',
        before: current,
        location: name,
      })
    }
    const next = ctx.author === '' ? '' : encodeXml(ctx.author)
    xml = xml.slice(0, m.index) + m[1] + next + m[3] + xml.slice(m.index + m[0].length)
  }
  clearAuthor('dc:creator')
  clearAuthor('cp:lastModifiedBy')
  const removable = ['dc:description', 'cp:keywords', 'dc:subject', 'cp:category', 'cp:contentStatus']
  for (const tag of removable) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`)
    const m = re.exec(xml)
    if (m === null) continue
    const current = decodeXml(m[1]).trim()
    const isDraftStatus = tag === 'cp:contentStatus' && DRAFT_STATUS.test(current)
    if (current !== '' && (GENERATOR_HINT.test(current) || isDraftStatus)) {
      xml = xml.slice(0, m.index) + xml.slice(m.index + m[0].length)
      ctx.findings.push({
        severity: 'removed',
        code: 'document-properties',
        category: 'metadata',
        message: tag === 'cp:contentStatus' ? '草稿状态字段' : '含生成器/过程信息的文档属性',
        before: current,
        location: name,
      })
    }
  }
  const lastPrinted = /<cp:lastPrinted>[\s\S]*?<\/cp:lastPrinted>/
  if (lastPrinted.test(xml)) {
    xml = xml.replace(lastPrinted, '')
    ctx.findings.push({ severity: 'removed', code: 'last-printed', category: 'metadata', message: '上次打印时间', location: name })
  }
  if (xml !== before) setXml(entries, name, xml, ctx)
}

/** 清理 docProps/app.xml 的生成库指纹。 */
function cleanAppProperties(entries, ctx) {
  const name = 'docProps/app.xml'
  let xml = getXml(entries, name)
  if (xml === undefined) return
  const before = xml
  for (const tag of ['Application', 'AppVersion', 'Company', 'Manager', 'Template']) {
    const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`)
    const m = re.exec(xml)
    if (m === null) continue
    const current = decodeXml(m[1]).trim()
    xml = xml.slice(0, m.index) + xml.slice(m.index + m[0].length)
    ctx.findings.push({
      severity: 'removed',
      code: 'app-properties',
      category: 'metadata',
      message: '生成应用/模板指纹',
      before: `${tag}=${current}`,
      location: name,
    })
  }
  if (xml !== before) setXml(entries, name, xml, ctx)
}

/** 清理含生成器/草稿字样的自定义属性。 */
function cleanCustomProperties(entries, ctx) {
  const name = 'docProps/custom.xml'
  let xml = getXml(entries, name)
  if (xml === undefined) return
  const propertyRe = /<property\b[^>]*>[\s\S]*?<\/property>/g
  let removed = 0
  xml = xml.replace(propertyRe, (block) => {
    const text = decodeXml(block.replace(/<[^>]+>/g, ' '))
    if (!GENERATOR_HINT.test(text) && !/draft|草稿|初稿|过程稿/i.test(text)) return block
    removed += 1
    ctx.findings.push({
      severity: 'removed',
      code: 'custom-properties',
      category: 'metadata',
      message: '含过程信息的自定义文档属性',
      before: text.replace(/\s+/g, ' ').trim().slice(0, 140),
      location: name,
    })
    return ''
  })
  if (removed === 0) return
  const left = xml.match(propertyRe)
  if (left === null || left.length === 0) {
    entries.delete(name)
    ctx.changed = true
    const relsName = '_rels/.rels'
    const rels = getXml(entries, relsName)
    if (rels !== undefined) {
      setXml(entries, relsName, rels.replace(/<Relationship\b[^>]*Target="[^"]*docProps\/custom\.xml"[^>]*\/>/g, ''), ctx)
    }
    const typesName = '[Content_Types].xml'
    const types = getXml(entries, typesName)
    if (types !== undefined) {
      setXml(entries, typesName, types.replace(/<Override\b[^>]*PartName="\/docProps\/custom\.xml"[^>]*\/>/g, ''), ctx)
    }
  } else {
    setXml(entries, name, xml, ctx)
  }
}

/** 删除模板缩略图及其关系。 */
function dropThumbnail(entries, ctx) {
  const thumb = 'docProps/thumbnail.jpeg'
  if (!entries.has(thumb)) return
  entries.delete(thumb)
  ctx.changed = true
  const relsName = '_rels/.rels'
  const rels = getXml(entries, relsName)
  if (rels !== undefined) {
    setXml(entries, relsName, rels.replace(/<Relationship\b[^>]*Target="[^"]*thumbnail\.jpeg"[^>]*\/>/g, ''), ctx)
  }
  const typesName = '[Content_Types].xml'
  const types = getXml(entries, typesName)
  if (types !== undefined) {
    setXml(entries, typesName, types.replace(/<Override\b[^>]*PartName="\/docProps\/thumbnail\.jpeg"[^>]*\/>/g, ''), ctx)
  }
  ctx.findings.push({ severity: 'removed', code: 'template-thumbnail', category: 'metadata', message: '模板缩略图', before: thumb, location: thumb })
}

function cleanCommonMetadata(entries, ctx) {
  cleanCoreProperties(entries, ctx)
  cleanAppProperties(entries, ctx)
  cleanCustomProperties(entries, ctx)
  dropThumbnail(entries, ctx)
}

function cleanDocx(entries, ctx) {
  const parts = [...entries.keys()].filter((name) => /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(name))
  for (const part of parts) {
    const xml = getXml(entries, part)
    if (xml === undefined) continue
    const withoutCallouts = removeMetaCalloutTables(xml, ctx.findings, part)
    const cleaned = cleanLeafBlocks(withoutCallouts, 'w:p', 'w:t', {
      orphanHeadings: part === 'word/document.xml',
      locationPrefix: part,
    }, ctx.findings)
    const next = dropEmptyTables(cleaned)
    setXml(entries, part, next, ctx)
  }
  // 批注
  const commentEntries = [...entries.keys()].filter((name) => /^word\/comments(?:Extended|Ids|Extensible)?\.xml$/i.test(name))
  let commentCount = 0
  let commentText = ''
  for (const name of commentEntries) {
    const xml = getXml(entries, name) ?? ''
    const re = /<w:comment\b[\s\S]*?<\/w:comment>/g
    const matches = xml.match(re) ?? []
    if (matches.length === 0) continue
    commentCount += matches.length
    if (commentText === '') commentText = textFromXml(matches[0], 'w:t')
  }
  if (commentCount > 0) {
    risk(ctx, 'unresolved-comments', `文档含 ${commentCount} 条批注，对外版应删除批注`, commentText || '（无文字）', 'word/comments*.xml')
  }
  // 修订
  const documentXml = getXml(entries, 'word/document.xml') ?? ''
  const revisions = (documentXml.match(/<w:(?:ins|del)\b/g) ?? []).length
  if (revisions > 0) risk(ctx, 'unaccepted-revisions', `文档含 ${revisions} 处未接受的修订，对外版应接受或拒绝后清除修订`, '', 'word/document.xml')
  // 隐藏文字
  const hidden = (documentXml.match(/<w:vanish(?:\s*\/>|\s[^>]*>)/g) ?? []).length
  if (hidden > 0) {
    ctx.findings.push({
      severity: 'warning',
      code: 'hidden-text',
      category: 'delivery-risk',
      message: `发现 ${hidden} 处隐藏文字格式，请确认没有内部备注`,
      location: 'word/document.xml',
    })
  }
  cleanCommonMetadata(entries, ctx)
}

function cleanPptx(entries, ctx) {
  const slideParts = [...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name)).sort()
  for (const part of slideParts) {
    const xml = getXml(entries, part)
    if (xml === undefined) continue
    // 隐藏幻灯片只提示，不擅自取消隐藏。
    if (/<p:sld\b[^>]*\bshow\s*=\s*["']0["']/i.test(xml)) {
      ctx.findings.push({
        severity: 'warning',
        code: 'hidden-slide',
        category: 'delivery-risk',
        message: '幻灯片处于隐藏状态，对外发送前请确认是否需要保留',
        location: part,
      })
    }
    const next = cleanLeafBlocks(xml, 'a:p', 'a:t', { orphanHeadings: false, locationPrefix: part }, ctx.findings)
    setXml(entries, part, next, ctx)
  }
  const chartParts = [...entries.keys()].filter((name) => /^ppt\/charts\/[^/]+\.xml$/i.test(name))
  for (const part of chartParts) {
    const xml = getXml(entries, part)
    if (xml === undefined) continue
    const next = cleanLeafBlocks(xml, 'a:p', 'a:t', { orphanHeadings: false, locationPrefix: part }, ctx.findings)
    setXml(entries, part, next, ctx)
  }
  const notesParts = [...entries.keys()].filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name))
  let notesWithText = 0
  let noteSample = ''
  for (const part of notesParts) {
    const xml = getXml(entries, part)
    if (xml === undefined) continue
    const beforeText = textFromXml(xml, 'a:t').replace(/\s+/g, ' ').trim()
    // 只有幻灯片编号/空白的备注页不算演讲者备注。
    if (beforeText.length >= 8 && !/^(?:\d+\s*)+$/.test(beforeText)) {
      notesWithText += 1
      if (noteSample === '') noteSample = beforeText.slice(0, 140)
    }
    const next = cleanLeafBlocks(xml, 'a:p', 'a:t', { orphanHeadings: false, locationPrefix: part }, ctx.findings)
    setXml(entries, part, next, ctx)
  }
  if (notesWithText > 0) {
    risk(ctx, 'speaker-notes', `发现 ${notesWithText} 页演讲者备注；对外版请清除备注或另存为无备注的演示稿`, noteSample, 'ppt/notesSlides/*.xml')
  }
  const commentParts = [...entries.keys()].filter((name) => /^ppt\/(?:comments\/[^/]+\.xml|threadedComments\/[^/]+\.xml)$/i.test(name))
  let comments = 0
  let sample = ''
  for (const part of commentParts) {
    const xml = getXml(entries, part) ?? ''
    const count = (xml.match(/<(?:p188:cm|p:cm|p15:threadedComment)\b/g) ?? []).length || ((/<a:t>/i.test(xml) && /comment/i.test(part)) ? 1 : 0)
    if (count > 0) {
      comments += count
      if (sample === '') sample = textFromXml(xml, 'a:t')
    }
  }
  if (comments > 0) risk(ctx, 'unresolved-comments', `演示文稿含 ${comments} 条批注，对外版应删除批注`, sample, 'ppt/comments/*.xml')
  cleanCommonMetadata(entries, ctx)
}

function cleanXlsx(entries, ctx) {
  const sharedName = 'xl/sharedStrings.xml'
  const shared = getXml(entries, sharedName)
  if (shared !== undefined) {
    const next = cleanLeafBlocks(shared, 'si', 't', { orphanHeadings: false, locationPrefix: sharedName }, ctx.findings)
    setXml(entries, sharedName, next, ctx)
  }
  const sheets = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort()
  for (const part of sheets) {
    const xml = getXml(entries, part)
    if (xml === undefined) continue
    const next = cleanLeafBlocks(xml, 'is', 't', { orphanHeadings: false, locationPrefix: part }, ctx.findings)
    setXml(entries, part, next, ctx)
  }
  const commentParts = [...entries.keys()].filter((name) => /^xl\/(?:comments\d*\.xml|threadedComments\/[^/]+\.xml)$/i.test(name))
  let comments = 0
  let sample = ''
  for (const part of commentParts) {
    const xml = getXml(entries, part) ?? ''
    const count = (xml.match(/<(?:comment|threadedComment)\b/g) ?? []).length
    if (count > 0) {
      comments += count
      if (sample === '') sample = textFromXml(xml, 't')
    }
  }
  if (comments > 0) risk(ctx, 'unresolved-comments', `工作簿含 ${comments} 条批注/批注回复，对外版应删除批注`, sample, 'xl/comments*.xml')
  const workbook = getXml(entries, 'xl/workbook.xml') ?? ''
  const hiddenSheets = []
  const sheetRe = /<sheet\b[^>]*>/g
  let m
  while ((m = sheetRe.exec(workbook)) !== null) {
    const tag = m[0]
    const state = /\bstate\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (state === 'hidden' || state === 'veryHidden') {
      hiddenSheets.push(/\bname\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? '未命名')
    }
  }
  if (hiddenSheets.length > 0) {
    risk(ctx, 'hidden-sheets', `工作簿含 ${hiddenSheets.length} 个隐藏工作表（${hiddenSheets.join('、')}）；对外版请取消隐藏后清理或删除`, hiddenSheets.join('、'), 'xl/workbook.xml')
  }
  const externalLinks = [...entries.keys()].filter((name) => /^xl\/externalLinks\/.+\.xml$/i.test(name))
  if (externalLinks.length > 0) {
    ctx.findings.push({
      severity: 'warning',
      code: 'external-links',
      category: 'delivery-risk',
      message: `工作簿保留了 ${externalLinks.length} 个外部链接缓存，请确认没有不应外发的数据`,
      location: 'xl/externalLinks/',
    })
  }
  cleanCommonMetadata(entries, ctx)
}

/**
 * 清洗一个 OOXML 文件字节。
 * @param {Buffer} buffer - 原文件字节。
 * @param {'docx'|'pptx'|'xlsx'} kind - 类型。
 * @param {{strict?:boolean, author?:string}} [options] - 选项。
 * @returns {{buffer:Buffer, changed:boolean, findings:Array<object>}} 结果。
 */
export function cleanOoxml(buffer, kind, options = {}) {
  const entries = new Map(readZip(buffer).map((entry) => [entry.name, entry]))
  const ctx = { changed: false, findings: [], strict: options.strict !== false, author: typeof options.author === 'string' ? options.author : '' }
  if (kind === 'docx') cleanDocx(entries, ctx)
  else if (kind === 'pptx') cleanPptx(entries, ctx)
  else if (kind === 'xlsx') cleanXlsx(entries, ctx)
  else throw new Error(`不支持的 OOXML 类型：${kind}`)
  if (!ctx.changed) return { buffer, changed: false, findings: ctx.findings }
  const out = writeZip([...entries.values()])
  return { buffer: out, changed: true, findings: ctx.findings }
}
