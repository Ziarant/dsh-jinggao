/**
 * PDF 只读审查器（零依赖，尽力而为）。
 *
 * PDF 的可见文字由内容流和嵌入字体共同决定，没有“安全地改一句话”的通用办法。因此净稿对 PDF：
 * - 抽取可读文字，检查过程话术/占位符；命中即阻断交付，要求清理源文件后重新导出；
 * - 检查 Info 元数据里的 AI/生成器线索；
 * - 扫描件、加密件或抽取不到文字时报告“未能验证”，不冒充通过。
 */

import { inflateRawSync, inflateSync } from 'node:zlib'
import { planText } from './plan.js'
import { normalizeForMatch } from './rules.js'

const AI_META = /(?:ChatGPT|Claude|Gemini|DeepSeek|Copilot|AI[- ]?generated|generated (?:by|with) (?:AI|ChatGPT|LLM)|人工智能生成|大模型生成|由\s*AI\s*生成)/iu

function latin1(buffer) {
  return Buffer.isBuffer(buffer) ? buffer.toString('latin1') : Buffer.from(buffer).toString('latin1')
}

function inflate(bytes) {
  try {
    return inflateSync(bytes)
  } catch {
    return inflateRawSync(bytes)
  }
}

/**
 * 解析 PDF 对象（含 PDF 1.5 对象流中的压缩对象）。
 * @param {Buffer} buffer - PDF 字节。
 * @returns {Map<number,{id:number,dict:string,stream?:Buffer}>} 对象表。
 */
function parseObjects(buffer) {
  const text = latin1(buffer)
  const objects = new Map()
  const objectRe = /(\d+)\s+(\d+)\s+obj\b/g
  let m
  while ((m = objectRe.exec(text)) !== null) {
    const id = Number(m[1])
    const end = text.indexOf('endobj', objectRe.lastIndex)
    if (end < 0) break
    const raw = text.slice(objectRe.lastIndex, end)
    objectRe.lastIndex = end + 6
    const streamMatch = /\bstream\r?\n/.exec(raw)
    if (streamMatch === null) {
      objects.set(id, { id, dict: raw.trim() })
      continue
    }
    let start = streamMatch.index + streamMatch[0].length
    let stop = raw.lastIndexOf('endstream')
    if (stop < start) stop = raw.length
    // 去掉 endstream 前恰好的一个换行。
    if (raw[stop - 1] === '\n') stop -= 1
    if (raw[stop - 1] === '\r') stop -= 1
    objects.set(id, {
      id,
      dict: raw.slice(0, streamMatch.index).trim(),
      stream: Buffer.from(raw.slice(start, Math.max(start, stop)), 'latin1'),
    })
  }
  // 解压对象流：把其中的小对象加入表中。
  for (const object of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(object.dict) || object.stream === undefined) continue
    try {
      const data = inflate(object.stream).toString('latin1')
      const n = Number(/\/N\s+(\d+)/.exec(object.dict)?.[1] ?? 0)
      const first = Number(/\/First\s+(\d+)/.exec(object.dict)?.[1] ?? 0)
      if (n <= 0) continue
      const header = data.slice(0, first).trim().split(/\s+/).map(Number)
      for (let i = 0; i < n; i += 1) {
        const id = header[i * 2]
        const offset = header[i * 2 + 1]
        if (!Number.isFinite(id) || !Number.isFinite(offset) || objects.has(id)) continue
        const nextOffset = i + 1 < n ? header[(i + 1) * 2 + 1] : data.length - first
        objects.set(id, { id, dict: data.slice(first + offset, first + nextOffset).trim() })
      }
    } catch {
      // 损坏的对象流不影响其余对象。
    }
  }
  return objects
}

/** 读取流对象的文本（仅 FlateDecode 或未压缩）。 */
function streamText(object) {
  if (object?.stream === undefined) return ''
  const dict = object.dict
  if (!/\/FlateDecode\b/.test(dict)) return object.stream.toString('latin1')
  if (/\/DCTDecode\b|\/JPXDecode\b|\/JBIG2Decode\b/.test(dict)) return ''
  try {
    return inflate(object.stream).toString('latin1')
  } catch {
    return ''
  }
}

/** 取字典里的间接引用。 */
function ref(dict, key) {
  const m = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R\\b`).exec(dict)
  return m === null ? undefined : Number(m[1])
}

/** 取 `<< ... >>` 平衡片段（从指定 /Key 后开始）。 */
function dictValueAfter(dict, key) {
  const m = new RegExp(`/${key}\\s*`).exec(dict)
  if (m === null) return undefined
  let i = m.index + m[0].length
  if (dict.startsWith('<<', i)) {
    let depth = 0
    for (let j = i; j < dict.length - 1; j += 1) {
      if (dict[j] === '<' && dict[j + 1] === '<') {
        depth += 1
        j += 1
      } else if (dict[j] === '>' && dict[j + 1] === '>') {
        depth -= 1
        j += 1
        if (depth === 0) return dict.slice(i, j + 1)
      }
    }
    return undefined
  }
  const r = /^(\d+)\s+\d+\s+R\b/.exec(dict.slice(i))
  return r === null ? undefined : dict.slice(i + r.index, i + r.index + r[0].length)
}

function resolveDict(objects, value) {
  if (value === undefined) return undefined
  const r = /^(\d+)\s+\d+\s+R$/.exec(value.trim())
  return r === null ? value : objects.get(Number(r[1]))?.dict
}

function hexToUnicode(hex) {
  const clean = hex.replace(/[^0-9a-f]/gi, '')
  if (clean === '') return ''
  const bytes = Buffer.from(clean, 'hex')
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes.readUInt16BE(i))
    return out
  }
  if (bytes.length === 1) return String.fromCharCode(bytes[0])
  let out = ''
  for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes.readUInt16BE(i))
  if (out === '' && bytes.length % 2 === 1) out = String.fromCharCode(bytes[bytes.length - 1])
  return out
}

/**
 * 解析 ToUnicode CMap。
 * @param {string} cmap - CMap 文本。
 * @returns {{codeBytes:number,map:Map<string,string>}} 映射。
 */
function parseCMap(cmap) {
  const map = new Map()
  let codeBytes = 1
  const space = /begincodespacerange([\s\S]*?)endcodespacerange/g
  let m
  while ((m = space.exec(cmap)) !== null) {
    const hexes = m[1].match(/<([0-9a-fA-F]+)>/g) ?? []
    for (const h of hexes) codeBytes = Math.max(codeBytes, (h.replace(/[<>]/g, '').length + 1) >> 1)
  }
  const charRe = /beginbfchar([\s\S]*?)endbfchar/g
  while ((m = charRe.exec(cmap)) !== null) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g
    let p
    while ((p = pairRe.exec(m[1])) !== null) {
      map.set(p[1].toUpperCase().padStart(codeBytes * 2, '0'), hexToUnicode(p[2]))
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g
  while ((m = rangeRe.exec(cmap)) !== null) {
    const lineRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g
    let line
    while ((line = lineRe.exec(m[1])) !== null) {
      const lo = Number.parseInt(line[1], 16)
      const hi = Number.parseInt(line[2], 16)
      const width = line[1].length
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo || hi - lo > 0xFFFF) continue
      if (line[3] !== undefined) {
        const base = Buffer.from(line[3].padEnd(Math.ceil(line[3].length / 4) * 4, '0'), 'hex')
        if (base.length < 2) continue
        const baseNum = base.readUInt16BE(base.length - 2)
        for (let code = lo; code <= hi; code += 1) {
          const key = code.toString(16).toUpperCase().padStart(width, '0')
          const bytes = Buffer.from(line[3], 'hex')
          bytes.writeUInt16BE((baseNum + (code - lo)) & 0xFFFF, bytes.length - 2)
          map.set(key, hexToUnicode(bytes.toString('hex')))
        }
      } else {
        const items = line[4].match(/<([0-9a-fA-F]+)>/g) ?? []
        for (let k = 0; k < items.length && lo + k <= hi; k += 1) {
          map.set((lo + k).toString(16).toUpperCase().padStart(width, '0'), hexToUnicode(items[k].replace(/[<>]/g, '')))
        }
      }
    }
  }
  return { codeBytes, map }
}

/** 解码 PDF 字面字符串中的转义与八进制。 */
function decodeLiteral(raw) {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    let ch = raw[i]
    if (ch !== '\\') {
      out += ch
      continue
    }
    i += 1
    if (i >= raw.length) break
    ch = raw[i]
    if (ch === 'n') out += '\n'
    else if (ch === 'r') out += '\r'
    else if (ch === 't') out += '\t'
    else if (ch === 'b') out += '\b'
    else if (ch === 'f') out += '\f'
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && raw[i + 1] === '\n') i += 1
    } else if (/[0-7]/.test(ch)) {
      let oct = ch
      while (oct.length < 3 && i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) {
        i += 1
        oct += raw[i]
      }
      out += String.fromCharCode(Number.parseInt(oct, 8) & 0xFF)
    } else {
      out += ch
    }
  }
  return out
}

/**
 * 把内容流拆成 token（字符串用 {kind:'string',bytes} 表示）。
 * @param {string} content - 内容流文本（latin1）。
 * @returns {Array<object>} token。
 */
function tokenizeContent(content) {
  const tokens = []
  let i = 0
  const n = content.length
  while (i < n) {
    const ch = content[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '%') {
      while (i < n && content[i] !== '\n' && content[i] !== '\r') i += 1
      continue
    }
    if (ch === '(') {
      let depth = 1
      let raw = ''
      i += 1
      while (i < n && depth > 0) {
        const c = content[i]
        if (c === '\\') {
          raw += c
          if (i + 1 < n) {
            raw += content[i + 1]
            if (content[i + 1] === '\r' && content[i + 2] === '\n') {
              i += 1
              raw += '\n'
            }
            i += 2
            continue
          }
          i += 1
          continue
        }
        if (c === '(') depth += 1
        else if (c === ')') {
          depth -= 1
          if (depth === 0) {
            i += 1
            break
          }
        }
        raw += c
        i += 1
      }
      tokens.push({ kind: 'string', bytes: Buffer.from(decodeLiteral(raw), 'latin1') })
      continue
    }
    if (ch === '<' && content[i + 1] !== '<') {
      const end = content.indexOf('>', i + 1)
      if (end < 0) break
      const hex = content.slice(i + 1, end).replace(/\s+/g, '').replace(/[^0-9a-f]/gi, '')
      tokens.push({ kind: 'string', bytes: Buffer.from(hex.length % 2 === 0 ? hex : `${hex}0`, 'hex') })
      i = end + 1
      continue
    }
    if (ch === '<' && content[i + 1] === '<') {
      i += 2
      continue
    }
    if (ch === '>' && content[i + 1] === '>') {
      i += 2
      continue
    }
    if (ch === '[' || ch === ']') {
      tokens.push({ kind: ch })
      i += 1
      continue
    }
    if (ch === '/') {
      let j = i + 1
      while (j < n && !/[\s/[\]<>()]/.test(content[j])) j += 1
      tokens.push({ kind: 'name', value: content.slice(i + 1, j) })
      i = j
      continue
    }
    let j = i
    while (j < n && !/[\s/[\]<>()]/.test(content[j])) j += 1
    const word = content.slice(i, j)
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) tokens.push({ kind: 'number', value: Number(word) })
    else tokens.push({ kind: 'operator', value: word })
    i = j === i ? i + 1 : j
  }
  return tokens
}

/** 按字体编码把字节解成可读文字。 */
function decodeBytes(bytes, cmap) {
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return bytes.subarray(2).swap16().toString('utf16le')
  if (cmap !== undefined && cmap.map.size > 0) {
    let out = ''
    const width = cmap.codeBytes
    for (let i = 0; i + width <= bytes.length; i += width) {
      const key = bytes.subarray(i, i + width).toString('hex').toUpperCase()
      const hit = cmap.map.get(key)
      if (hit !== undefined) out += hit
      else if (width === 1) out += String.fromCharCode(bytes[i])
    }
    return out
  }
  let out = ''
  for (const byte of bytes) {
    if (byte >= 32 || byte === 10 || byte === 13 || byte === 9) out += String.fromCharCode(byte)
  }
  return out
}

/**
 * 从内容流中提取可见文本。
 * @param {string} content - 内容流。
 * @param {Map<string,object>} cmaps - 字体资源名到 CMap 的映射。
 * @returns {string} 文本。
 */
function extractTextFromContent(content, cmaps) {
  const tokens = tokenizeContent(content)
  const stack = []
  const out = []
  let currentFont = null
  let arrayCollect = null
  let inText = false
  const show = (item) => {
    if (item?.kind === 'string') out.push(decodeBytes(item.bytes, cmaps.get(currentFont)))
  }
  for (const token of tokens) {
    if (token.kind === '[') {
      arrayCollect = []
      continue
    }
    if (token.kind === ']') {
      stack.push({ kind: 'array', items: arrayCollect ?? [] })
      arrayCollect = null
      continue
    }
    if (arrayCollect !== null) {
      arrayCollect.push(token)
      continue
    }
    if (token.kind !== 'operator') {
      stack.push(token)
      if (stack.length > 80) stack.splice(0, stack.length - 80)
      continue
    }
    const op = token.value
    const last = stack[stack.length - 1]
    if (op === 'BT') {
      inText = true
    } else if (op === 'ET') {
      inText = false
      out.push('\n')
    } else if (op === 'Tf') {
      const name = [...stack].reverse().find((item) => item.kind === 'name')
      currentFont = name?.value ?? null
    } else if (op === 'Tj' || op === "'" || op === '"') {
      if (op !== 'Tj') out.push('\n')
      if (inText) show(last)
    } else if (op === 'TJ') {
      if (inText && last?.kind === 'array') {
        for (const item of last.items) {
          if (item.kind === 'number' && item.value <= -180) out.push(' ')
          else show(item)
        }
      }
    } else if (op === 'T*') {
      out.push('\n')
    } else if (op === 'Td' || op === 'TD') {
      const ty = stack[stack.length - 1]?.kind === 'number' ? stack[stack.length - 1].value : 0
      const tx = stack[stack.length - 2]?.kind === 'number' ? stack[stack.length - 2].value : 0
      if (ty !== 0) out.push('\n')
      else if (Math.abs(tx) > 8) out.push(' ')
    } else if (op === 'Tm') {
      out.push('\n')
    }
    stack.length = 0
  }
  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

const SIMPLE_FONT_NAMES = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'])

/** 解析某一页的字体 CMap 表。 */
function pageCMaps(objects, pageDict) {
  const cmaps = new Map()
  let resources = resolveDict(objects, dictValueAfter(pageDict, 'Resources'))
  if (resources === undefined) return cmaps
  const fontValue = dictValueAfter(resources, 'Font')
  let fontDict = resolveDict(objects, fontValue)
  if (fontDict === undefined) {
    // 少数 PDF 的字体字典直接展开在 Resources 里；退化为全页正则。
    fontDict = resources
  }
  const fontRe = /\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+\d+\s+R\b/g
  let m
  while ((m = fontRe.exec(fontDict)) !== null) {
    const font = objects.get(Number(m[2]))
    if (font === undefined) continue
    const toUni = ref(font.dict, 'ToUnicode')
    if (toUni !== undefined) {
      const stream = streamText(objects.get(toUni))
      if (stream !== '') cmaps.set(m[1], parseCMap(stream))
    }
  }
  return cmaps
}

/**
 * 抽取每页文字。
 * @param {Map<number,object>} objects - 解析后的对象表。
 * @returns {{pages:string[], unverified:boolean, reason?:string}} 文本。
 */
function extractPdfText(objects) {
  const pageObjects = [...objects.values()].filter((object) => /\/Type\s*\/Page\b/.test(object.dict) && !/\/Type\s*\/Pages\b/.test(object.dict))
  if (pageObjects.length === 0) return { pages: [], unverified: true, reason: '未找到可读的页面对象' }
  const pages = []
  for (const page of pageObjects) {
    let contents = []
    const arrayMatch = /\/Contents\s*\[([^\]]+)\]/.exec(page.dict)
    if (arrayMatch !== null) {
      const refs = [...arrayMatch[1].matchAll(/(\d+)\s+\d+\s+R\b/g)].map((r) => Number(r[1]))
      contents = refs.map((id) => streamText(objects.get(id))).filter((v) => v !== '')
    } else {
      const one = ref(page.dict, 'Contents')
      if (one !== undefined) {
        const value = streamText(objects.get(one))
        if (value !== '') contents = [value]
      }
    }
    const cmaps = pageCMaps(objects, page.dict)
    let text = ''
    for (const content of contents) {
      text += `${extractTextFromContent(content, cmaps)}\n`
    }
    pages.push(text.trim())
  }
  const total = pages.join('').trim()
  if (total === '') return { pages, unverified: true, reason: 'PDF 没有可抽取的文字层（可能是扫描件、加密件或字体缺少 ToUnicode 映射）' }
  return { pages, unverified: false }
}

/** 提取 Info 字典元数据（只做线索检查）。 */
function extractMetadata(buffer, objects) {
  const text = latin1(buffer)
  const infoId = /\/Info\s+(\d+)\s+\d+\s+R/.exec(text.slice(-65536))?.[1]
  const infoRaw = infoId === undefined ? '' : (objects.get(Number(infoId))?.dict ?? '')
  const fields = {}
  for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) {
    const m = new RegExp(`/${key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`, 's').exec(infoRaw)
    if (m !== null) fields[key] = normalizeForMatch(decodeLiteral(m[1]))
    else {
      const hex = new RegExp(`/${key}\\s*<([0-9a-fA-F\\s]+)>`).exec(infoRaw)
      if (hex !== null) fields[key] = normalizeForMatch(hexToUnicode(hex[1]))
    }
  }
  return fields
}

/**
 * 审查 PDF（只读）。
 * @param {Buffer} buffer - PDF 字节。
 * @param {{strict?:boolean}} [options] - 选项。
 * @returns {{findings:Array<object>, unverified:boolean, reason?:string, textLength:number}} 审查结果。
 */
export function inspectPdf(buffer, options = {}) {
  const strict = options.strict !== false
  const findings = []
  if (latin1(buffer.subarray(0, 5)) !== '%PDF-') throw new Error('不是有效的 PDF 文件')
  if (/\/Encrypt\s+\d+\s+\d+\s+R\b/.test(latin1(buffer.subarray(Math.max(0, buffer.length - 131072))))) {
    return { findings, unverified: true, reason: 'PDF 已加密，无法读取正文', textLength: 0 }
  }
  const objects = parseObjects(buffer)
  const metadata = extractMetadata(buffer, objects)
  for (const [key, value] of Object.entries(metadata)) {
    if (!AI_META.test(value)) continue
    findings.push({
      severity: strict ? 'blocker' : 'warning',
      code: 'pdf-ai-metadata',
      category: 'metadata',
      message: `PDF 元数据 ${key} 含 AI/生成线索，请从清理后的源文件重新导出`,
      before: `${key}=${value}`.slice(0, 180),
      location: 'PDF Info',
    })
  }
  let extracted
  try {
    extracted = extractPdfText(objects)
  } catch (error) {
    return { findings, unverified: true, reason: `PDF 文字抽取失败：${String(error?.message ?? error)}`, textLength: 0 }
  }
  const textLength = extracted.pages.join('').trim().length
  if (extracted.unverified) return { findings, unverified: true, reason: extracted.reason, textLength }
  for (let p = 0; p < extracted.pages.length; p += 1) {
    const pageText = extracted.pages[p]
    if (pageText === '') continue
    const plan = planText(pageText, { metaHeadings: false, placeholderSeverity: 'blocker' })
    for (const finding of plan.findings) {
      if (finding.severity === 'removed') {
        findings.push({
          severity: 'blocker',
          code: 'pdf-residue',
          category: 'pdf-residue',
          message: `PDF 第 ${p + 1} 页含过程话术；请清理源文件后重新导出 PDF`,
          before: finding.before,
          location: `PDF 第 ${p + 1} 页`,
        })
      } else {
        findings.push({ ...finding, location: `PDF 第 ${p + 1} 页` })
      }
    }
  }
  return { findings, unverified: false, textLength }
}
