/**
 * 句子级清洗计划：既告诉文本引擎删哪些字符，也能把同一组删除区间映射回 OOXML 的多个 run。
 */

import { matchPlaceholder, matchPrefix, matchStrong, normalizeForMatch } from './rules.js'

/**
 * 把一段文本切成句子，保留每条句子在原文里的精确区间。
 * 支持中英文句末标点；小数点、常见缩写、URL 里的点不切。
 * @param {string} text - 待切文本。
 * @returns {{text:string,start:number,end:number}[]} 句子及区间。
 */
export function splitSentences(text) {
  const input = String(text ?? '')
  const out = []
  let start = 0
  let i = 0
  const push = (end) => {
    if (end <= start) return
    const raw = input.slice(start, end)
    if (raw.trim() !== '') out.push({ text: raw, start, end })
    start = end
  }
  while (i < input.length) {
    const ch = input[i]
    if (ch === '\n' || ch === '\r') {
      push(i)
      if (ch === '\r' && input[i + 1] === '\n') i += 1
      start = i + 1
      i += 1
      continue
    }
    const isCjkStop = ch === '。' || ch === '！' || ch === '？'
    const isLatinStop = ch === '!' || ch === '?' || ch === '.'
    if (!isCjkStop && !isLatinStop) {
      i += 1
      continue
    }
    if (ch === '.') {
      const prev = input[i - 1] ?? ''
      const next = input[i + 1] ?? ''
      if (/\d/.test(prev) && /\d/.test(next)) {
        i += 1
        continue
      }
      const before = input.slice(Math.max(start, i - 8), i)
      if (/(?:^|\s)(?:e\.g|i\.e|vs|etc|Mr|Mrs|Ms|Dr|Prof|No|Fig|Eq|St)\.$/i.test(before + '.')) {
        i += 1
        continue
      }
    }
    // 句末标点连续出现（?!、...）一并收入；后面的右引号/右括号归当前句。
    let end = i + 1
    while (end < input.length && /[。！？.!?]/.test(input[end])) {
      if (input[end] === '.' && /\d/.test(input[end - 1] ?? '') && /\d/.test(input[end + 1] ?? '')) break
      end += 1
    }
    while (end < input.length && /[”’」』）)\]】]/.test(input[end])) end += 1
    if (ch === '.' || ch === '!' || ch === '?') {
      const after = input[end] ?? ''
      if (after !== '' && !/\s/.test(after)) {
        i += 1
        continue
      }
    }
    push(end)
    i = end
  }
  push(input.length)
  return out
}

const PLACEHOLDER_NOISE = /[\s。！？，,；;：:、.!?\-–—…（）()【】\[\]"'“”‘’]/g

/**
 * 判断一个占位符命中是否真的像“待填缺口”，而不是说明文里引用/讨论这些词。
 * 例：“备注：待补充”“待补充”“【此处填写公司名称】”是缺口；
 * “客户反馈中提到的‘待补充’事项已关闭”是正常叙述，不阻断。
 * @param {string} sentence - 完整句子。
 * @param {{snippet:string}} placeholder - 占位符命中。
 * @returns {boolean} 是否阻断。
 */
export function isLikelyPlaceholder(sentence, placeholder) {
  const normalized = normalizeForMatch(sentence)
  const compact = normalized.replace(PLACEHOLDER_NOISE, '')
  const snippet = normalizeForMatch(placeholder.snippet)
  const compactSnippet = snippet.replace(PLACEHOLDER_NOISE, '')
  if (compact === '' || compactSnippet === '') return false
  const index = compact.indexOf(compactSnippet)
  if (index === 0) return true
  if (compact.endsWith(compactSnippet) && compact.length <= 18) return true
  if (compactSnippet.length / compact.length >= 0.8) return true
  const rawIndex = normalized.indexOf(snippet)
  if (rawIndex > 0) {
    const prefix = normalized.slice(0, rawIndex)
    if (/(?:备注|说明|待办|下一步|待处理|负责人|日期|金额|主题|标题|姓名|公司|职位|电话|邮箱|地址|项目|事项|内容|附件|链接|状态|名称|Name|Note|Remark|Owner|Date|Amount|Status|Title)\s*[：:]\s*$/iu.test(prefix)) return true
  }
  return false
}

/**
 * 生成一段文本的删除区间与发现项。
 * @param {string} text - 原文本（段落、单元格、行内文本）。
 * @param {{metaHeadings?:boolean, placeholderSeverity?:'blocker'|'warning'}} [options] - 选项。
 * @returns {{edits:Array<{start:number,end:number,code:string,category:string,message:string,before:string,after:string}>, findings:Array<object>}}
 */
export function planText(text, options = {}) {
  const input = String(text ?? '')
  const edits = []
  const findings = []
  const placeholderSeverity = options.placeholderSeverity ?? 'blocker'
  for (const sentence of splitSentences(input)) {
    const raw = input.slice(sentence.start, sentence.end)
    const leading = raw.length - raw.replace(/^\s+/, '').length
    const start = sentence.start + leading
    const end = sentence.end - (raw.length - raw.replace(/\s+$/, '').length)
    const trimmed = input.slice(start, end)
    if (trimmed === '') continue
    const ph = matchPlaceholder(trimmed)
    if (ph !== undefined && isLikelyPlaceholder(trimmed, ph)) {
      findings.push({
        severity: placeholderSeverity,
        code: ph.id,
        category: ph.category,
        message: ph.message,
        before: ph.snippet,
      })
      continue
    }
    const strong = matchStrong(trimmed, options)
    if (strong !== undefined) {
      edits.push({
        start,
        end,
        code: strong.id,
        category: strong.category,
        message: strong.message,
        before: trimmed,
        after: '',
      })
      findings.push({
        severity: 'removed',
        code: strong.id,
        category: strong.category,
        message: strong.message,
        before: trimmed,
      })
      continue
    }
    const prefix = matchPrefix(trimmed)
    if (prefix !== undefined) {
      const removeEnd = start + prefix.length
      edits.push({
        start,
        end: removeEnd,
        code: prefix.id,
        category: prefix.category,
        message: prefix.message,
        before: input.slice(start, removeEnd),
        after: '',
      })
      findings.push({
        severity: 'removed',
        code: prefix.id,
        category: prefix.category,
        message: prefix.message,
        before: input.slice(start, removeEnd),
        after: input.slice(removeEnd, end),
      })
    }
  }
  return { edits, findings }
}

/**
 * 按区间应用删除（只支持删除，不支持插入）。
 * @param {string} text - 原文本。
 * @param {{start:number,end:number}[]} edits - 删除区间。
 * @returns {string} 删除后的文本。
 */
export function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start)
  let out = String(text ?? '')
  for (const edit of sorted) {
    if (edit.end > edit.start) out = out.slice(0, edit.start) + out.slice(edit.end)
  }
  return out
}

/**
 * 一段文本是否在清洗后不再含任何实质字符（只剩空格和标点）。
 * @param {string} text - 文本。
 * @returns {boolean} 是否为空。
 */
export function isEffectivelyEmpty(text) {
  return normalizeForMatch(text).replace(/[\s。！？，,；;：:、.!?\-–—…（）()【】\[\]"'“”‘’]/g, '') === ''
}
