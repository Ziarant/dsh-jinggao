/**
 * HTML 成稿清洗器（零 DOM 依赖）。
 *
 * 以 token 形式遍历标签与文本：
 * - 只删整块均为过程话术的段落/列表/标题/块容器；有业务内容的块只做句级删改。
 * - script/style/pre/code/svg 等标签内部完全跳过。
 * - 注释、generator meta 不进成稿；空壳过程标题随说明文字一起消失。
 */

import { applyEdits, isEffectivelyEmpty, planText } from './plan.js'
import { isMetaHeading, normalizeForMatch, normalizeText } from './rules.js'

const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/?[A-Za-z][^<>]*?>|[^<]+/g
const SKIP_TAGS = new Set(['script', 'style', 'pre', 'code', 'textarea', 'svg', 'math', 'template', 'noscript'])
const REMOVABLE_TAGS = new Set([
  'p', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'blockquote', 'figcaption', 'caption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'section', 'article', 'header', 'footer', 'aside', 'main',
])
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', middot: '·',
}

/** 解码常见 HTML 实体（保留不认识的原样）。 */
function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[body.toLowerCase()] ?? whole
  })
}

/** 输出 HTML 文本节点时的最小转义。 */
function encodeHtmlText(text) {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 词法切分。
 * @param {string} html - 原文。
 * @returns {Array<{type:string,raw:string,start:number,end:number,name?:string,closing?:boolean,selfClosing?:boolean}>} token 列表。
 */
function tokenize(html) {
  const tokens = []
  TOKEN_RE.lastIndex = 0
  let m
  while ((m = TOKEN_RE.exec(html)) !== null) {
    const raw = m[0]
    const token = { type: 'text', raw, start: m.index, end: m.index + raw.length }
    if (raw.startsWith('<!--')) {
      token.type = 'comment'
    } else if (raw.startsWith('<!') || raw.startsWith('<?')) {
      token.type = 'raw'
    } else if (raw.startsWith('<')) {
      const tag = /^<\s*(\/?)\s*([A-Za-z][\w:-]*)/.exec(raw)
      if (tag === null) {
        token.type = 'text'
      } else {
        token.type = 'tag'
        token.closing = tag[1] === '/'
        token.name = tag[2].toLowerCase()
        token.selfClosing = /\/\s*>$/.test(raw) || VOID_TAGS.has(token.name)
      }
    }
    tokens.push(token)
  }
  return tokens
}

/**
 * 把一个 token 区间的可见纯文本抽出来（跳过脚本/样式/代码）。
 * @param {Array<object>} tokens - token 列表。
 * @param {number} from - 开始下标（含）。
 * @param {number} to - 结束下标（含边界）。
 * @returns {{text:string, containsSkipped:boolean}} 纯文本。
 */
function plainText(tokens, from, to) {
  let text = ''
  let skipDepth = 0
  let containsSkipped = false
  for (let i = from; i <= to; i += 1) {
    const token = tokens[i]
    if (token.type === 'tag') {
      if (SKIP_TAGS.has(token.name)) {
        containsSkipped = true
        if (token.closing) skipDepth = Math.max(0, skipDepth - 1)
        else if (!token.selfClosing) skipDepth += 1
      }
      continue
    }
    if (token.type !== 'text' || skipDepth > 0) continue
    text += decodeEntities(token.raw)
  }
  return { text, containsSkipped }
}

/**
 * 找出所有成对标签的起止 token 下标。
 * @param {Array<object>} tokens - token 列表。
 * @returns {Array<{tag:string,open:number,close:number}>} 配对列表。
 */
function pairedTags(tokens) {
  const stacks = new Map()
  const pairs = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token.type !== 'tag' || token.selfClosing) continue
    const stack = stacks.get(token.name) ?? []
    if (!token.closing) {
      stack.push(i)
      stacks.set(token.name, stack)
      continue
    }
    const open = stack.pop()
    if (open !== undefined) pairs.push({ tag: token.name, open, close: i })
  }
  return pairs.sort((a, b) => a.open - b.open || b.close - a.close)
}

/**
 * 清洗 HTML。
 * @param {string} input - 原文。
 * @param {{placeholderSeverity?:'blocker'|'warning'}} [options] - 选项。
 * @returns {{text:string, changed:boolean, findings:Array<object>}} 结果。
 */
export function cleanHtml(input, options = {}) {
  const original = String(input ?? '').replace(/^\uFEFF/, '')
  const tokens = tokenize(original)
  const findings = []
  const removedRanges = []
  /** 被认定为“内容块（过程话术）整体删除”的区间，用于判断标题是否已空壳。 */
  const contentRemovedRanges = []
  const isRemoved = (index) => removedRanges.some((range) => index >= range[0] && index <= range[1])
  const isContentRemoved = (index) => contentRemovedRanges.some((range) => index >= range[0] && index <= range[1])
  const beforeRemovedCount = () => removedRanges.length

  // 注释和 generator meta：不进对外成稿。
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token.type === 'comment') {
      if (/^<!--\s*\[if\b/i.test(token.raw) || /\bSPDX-License-Identifier\b|Copyright\s*(?:\(c\)|©)|©\s*\d{4}/i.test(token.raw)) continue
      removedRanges.push([i, i])
      findings.push({
        severity: 'removed',
        code: 'html-comment',
        category: 'comment',
        message: 'HTML 内部注释',
        before: token.raw.replace(/\s+/g, ' ').slice(0, 160),
        location: `字符 ${token.start + 1}`,
      })
    } else if (token.type === 'tag' && token.name === 'meta' && /\bname\s*=\s*["']?generator["']?/i.test(token.raw)) {
      removedRanges.push([i, i])
      findings.push({
        severity: 'removed',
        code: 'html-generator-meta',
        category: 'metadata',
        message: 'HTML generator 元标签',
        before: token.raw.slice(0, 160),
        location: `字符 ${token.start + 1}`,
      })
    }
  }

  // 整块都是过程话术的节点直接移除；有业务内容的节点保留并下钻到文本。
  const pairs = pairedTags(tokens)
  for (const pair of pairs) {
    if (!REMOVABLE_TAGS.has(pair.tag)) continue
    if (removedRanges.some((range) => pair.open >= range[0] && pair.open <= range[1])) continue
    const plain = plainText(tokens, pair.open, pair.close)
    if (plain.containsSkipped || plain.text.trim() === '') continue
    const plan = planText(plain.text, { metaHeadings: false })
    if (plan.edits.length === 0 || plan.findings.some((f) => f.severity === 'blocker')) continue
    const cleaned = applyEdits(plain.text, plan.edits)
    if (!isEffectivelyEmpty(cleaned)) continue
    removedRanges.push([pair.open, pair.close])
    contentRemovedRanges.push([pair.open, pair.close])
    for (const finding of plan.findings) {
      findings.push({ ...finding, location: `<${pair.tag}> 块` })
    }
  }

  // 说明块被删后，只剩空壳的过程说明标题也移除。
  for (const pair of pairs) {
    if (!HEADING_TAGS.has(pair.tag)) continue
    if (removedRanges.some((range) => pair.open >= range[0] && pair.open <= range[1])) continue
    const plain = plainText(tokens, pair.open, pair.close)
    if (!isMetaHeading(plain.text)) continue
    let next = pair.close + 1
    let followedByContentRemoval = false
    while (next < tokens.length) {
      if (isContentRemoved(next)) {
        followedByContentRemoval = true
        break
      }
      // 注释/generator meta 的移除不算“标题没有正文”；跳过它们继续看后续节点。
      if (removedRanges.some((range) => next >= range[0] && next <= range[1])) {
        next += 1
        continue
      }
      const token = tokens[next]
      if (token.type === 'text' && token.raw.trim() === '') {
        next += 1
        continue
      }
      break
    }
    const nextToken = tokens[next]
    const emptyAfter = followedByContentRemoval
      || nextToken === undefined
      || (nextToken.type === 'tag' && (nextToken.closing || HEADING_TAGS.has(nextToken.name)))
    if (!emptyAfter) continue
    removedRanges.push([pair.open, pair.close])
    contentRemovedRanges.push([pair.open, pair.close])
    findings.push({
      severity: 'removed',
      code: 'orphan-meta-heading',
      category: 'meta-heading',
      message: '没有正文的过程说明标题',
      before: normalizeForMatch(plain.text),
      location: `<${pair.tag}> 标题`,
    })
  }

  // 文本节点：句级删改，保留标签之间的空白节奏。
  let skipDepth = 0
  const out = []
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (isRemoved(i)) continue
    if (token.type === 'tag') {
      if (SKIP_TAGS.has(token.name)) {
        if (token.closing) skipDepth = Math.max(0, skipDepth - 1)
        else if (!token.selfClosing) skipDepth += 1
      }
      out.push(token.raw)
      continue
    }
    if (token.type !== 'text' || skipDepth > 0) {
      out.push(token.raw)
      continue
    }
    const decoded = decodeEntities(token.raw)
    if (decoded.trim() === '') {
      out.push(token.raw)
      continue
    }
    const plan = planText(decoded, { metaHeadings: false })
    if (plan.edits.length === 0 && plan.findings.length === 0) {
      out.push(token.raw)
      continue
    }
    for (const finding of plan.findings) {
      findings.push({ ...finding, location: `字符 ${token.start + 1}` })
    }
    if (plan.edits.length === 0) {
      out.push(token.raw)
      continue
    }
    const leading = /^\s/.test(decoded) ? ' ' : ''
    const trailing = /\s$/.test(decoded) ? ' ' : ''
    const cleaned = applyEdits(decoded, plan.edits)
    if (isEffectivelyEmpty(cleaned)) continue
    out.push(leading + encodeHtmlText(normalizeText(cleaned)) + trailing)
  }

  let html = out.join('')
  // 多次清理空元素（嵌套空壳），但不碰 td/th/table 结构。
  const emptyTag = /<(p|li|h[1-6]|blockquote|figcaption|div|section|article|header|footer|aside|main|ul|ol|dl|dt|dd|strong|em|span)\b[^>]*>\s*<\/\1>/gi
  for (let n = 0; n < 8; n += 1) {
    const next = html.replace(emptyTag, '')
    if (next === html) break
    html = next
  }
  html = html
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]+\n/gm, '\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '\n')
  if (!html.includes('\n') && original.endsWith('\n') && !html.endsWith('\n')) html += '\n'
  const changed = html !== original
  // 文本级删除的发现项已经记录；这里补齐“有改动但被折叠为空行”的场景无需额外项。
  void beforeRemovedCount
  return { text: html, changed, findings }
}
