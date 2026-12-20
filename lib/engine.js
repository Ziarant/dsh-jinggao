/**
 * 净稿统一引擎：按扩展名路由到 Markdown / HTML / OOXML / PDF 适配器，生成可审计的报告。
 */

import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { cleanHtml } from './html.js'
import { cleanMarkdown } from './markdown.js'
import { cleanOoxml } from './ooxml.js'
import { inspectPdf } from './pdf.js'

export const SUPPORTED_EXTENSIONS = Object.freeze(['md', 'markdown', 'docx', 'xlsx', 'pptx', 'html', 'htm', 'pdf'])

const KINDS = new Map([
  ['.md', { kind: 'md', format: 'Markdown' }],
  ['.markdown', { kind: 'md', format: 'Markdown' }],
  ['.mdown', { kind: 'md', format: 'Markdown' }],
  ['.html', { kind: 'html', format: 'HTML' }],
  ['.htm', { kind: 'html', format: 'HTML' }],
  ['.docx', { kind: 'docx', format: 'Word' }],
  ['.pptx', { kind: 'pptx', format: 'PowerPoint' }],
  ['.xlsx', { kind: 'xlsx', format: 'Excel' }],
  ['.pdf', { kind: 'pdf', format: 'PDF' }],
])

const IGNORE_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'coverage', '__pycache__', '.venv', 'venv', '.next', '.dsh'])
const DEFAULT_MAX_BYTES = 40 * 1024 * 1024

/**
 * @param {string} filePath - 路径。
 * @returns {{kind:string,format:string}|undefined} 类型信息。
 */
export function documentKind(filePath) {
  return KINDS.get(extname(String(filePath ?? '')).toLowerCase())
}

export function isSupportedDocument(filePath) {
  return documentKind(filePath) !== undefined
}

function summarize(findings) {
  return {
    removed: findings.filter((f) => f.severity === 'removed').length,
    blockers: findings.filter((f) => f.severity === 'blocker').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    infos: findings.filter((f) => f.severity === 'info').length,
  }
}

/**
 * 处理单个文件。
 * @param {string} filePath - 绝对路径。
 * @param {{write?:boolean, strict?:boolean, author?:string, backupDir?:string, maxBytes?:number}} [options] - 选项。
 * @returns {object} 报告。
 */
export function processFile(filePath, options = {}) {
  const absolute = resolve(String(filePath))
  const name = basename(absolute)
  const info = documentKind(absolute)
  if (info === undefined) {
    return {
      path: absolute, name, format: '其他', kind: 'unsupported', status: 'skipped', blocked: false,
      changed: false, applied: false, wouldChange: false, unverified: false,
      findings: [], summary: { removed: 0, blockers: 0, warnings: 1, infos: 0 },
      message: '不在净稿支持的六类文件范围内',
    }
  }
  const write = options.write !== false
  const strict = options.strict !== false
  const author = typeof options.author === 'string' ? options.author : ''
  const maxBytes = Number.isFinite(options.maxBytes) ? Number(options.maxBytes) : DEFAULT_MAX_BYTES
  let raw
  try {
    const stat = statSync(absolute)
    if (!stat.isFile()) throw new Error('目标不是普通文件')
    if (stat.size > maxBytes) {
      return {
        path: absolute, name, format: info.format, kind: info.kind, status: 'needs_review', blocked: true,
        changed: false, applied: false, wouldChange: false, unverified: false,
        findings: [{ severity: 'blocker', code: 'file-too-large', category: 'limit', message: `文件 ${stat.size} 字节，超过单文件 ${maxBytes} 字节上限，未审查` }],
        summary: { removed: 0, blockers: 1, warnings: 0, infos: 0 },
      }
    }
    raw = readFileSync(absolute)
  } catch (error) {
    return {
      path: absolute, name, format: info.format, kind: info.kind, status: 'needs_review', blocked: true,
      changed: false, applied: false, wouldChange: false, unverified: false,
      findings: [{ severity: 'blocker', code: 'file-unreadable', category: 'io', message: `无法读取文件：${String(error?.message ?? error)}` }],
      summary: { removed: 0, blockers: 1, warnings: 0, infos: 0 },
    }
  }

  let findings = []
  let changed = false
  let unverified = false
  let reason
  let newBuffer = raw
  try {
    if (info.kind === 'md') {
      const result = cleanMarkdown(raw.toString('utf8'), { placeholderSeverity: 'blocker' })
      findings = result.findings
      changed = result.changed
      if (changed) newBuffer = Buffer.from(result.text, 'utf8')
    } else if (info.kind === 'html') {
      const result = cleanHtml(raw.toString('utf8'), { placeholderSeverity: 'blocker' })
      findings = result.findings
      changed = result.changed
      if (changed) newBuffer = Buffer.from(result.text, 'utf8')
    } else if (info.kind === 'pdf') {
      const result = inspectPdf(raw, { strict })
      findings = result.findings
      unverified = result.unverified === true
      reason = result.reason
      if (unverified) {
        findings.push({
          severity: 'warning', code: 'pdf-unverified', category: 'verification',
          message: result.reason ?? 'PDF 未能验证，请人工抽查', location: 'PDF',
        })
      }
    } else {
      const result = cleanOoxml(raw, info.kind, { strict, author })
      findings = result.findings
      changed = result.changed
      if (changed) newBuffer = result.buffer
    }
  } catch (error) {
    findings.push({
      severity: 'blocker', code: 'file-corrupt-or-unsupported', category: 'io',
      message: `无法解析或重写该文件：${String(error?.message ?? error)}。请确认文件未损坏后重试`,
    })
    return {
      path: absolute, name, format: info.format, kind: info.kind, status: 'needs_review', blocked: true,
      changed: false, applied: false, wouldChange: false, unverified: false, findings,
      summary: summarize(findings),
    }
  }

  const summaryBefore = summarize(findings)
  const blockedBefore = summaryBefore.blockers > 0
  let applied = false
  let backupPath
  let writeError
  if (changed && write) {
    try {
      if (typeof options.backupDir === 'string' && options.backupDir !== '') {
        mkdirSync(options.backupDir, { recursive: true })
        backupPath = join(options.backupDir, `${Date.now()}-${randomUUID().slice(0, 8)}-${name}.bak`)
        copyFileSync(absolute, backupPath)
      }
      writeFileSync(absolute, newBuffer)
      applied = true
    } catch (error) {
      writeError = String(error?.message ?? error)
      findings.push({
        severity: 'blocker', code: 'write-failed', category: 'io',
        message: `清理结果写回失败：${writeError}`,
      })
    }
  }

  const summary = summarize(findings)
  let status
  if (summary.blockers > 0) status = 'needs_review'
  else if (changed && !applied) status = 'needs_clean'
  else if (changed && applied) status = 'cleaned'
  else if (unverified) status = 'unverified'
  else status = 'pass'
  const blocked = status === 'needs_review'
  return {
    path: absolute,
    name,
    format: info.format,
    kind: info.kind,
    status,
    blocked,
    changed,
    applied,
    wouldChange: changed,
    unverified,
    reason,
    backupPath,
    findings: findings.slice(0, 120),
    summary,
  }
}

/**
 * 逐文件处理（去重、保留顺序）。
 * @param {string[]} paths - 文件路径。
 * @param {Parameters<typeof processFile>[1]} [options] - 选项。
 * @returns {{ok:boolean, summary:object, files:object[]}} 汇总。
 */
export function processFiles(paths, options = {}) {
  const seen = new Set()
  const files = []
  for (const path of paths ?? []) {
    if (typeof path !== 'string' || path.trim() === '') continue
    const absolute = resolve(path.trim())
    if (seen.has(absolute)) continue
    seen.add(absolute)
    files.push(processFile(absolute, options))
  }
  const summary = {
    files: files.length,
    cleaned: files.filter((f) => f.status === 'cleaned').length,
    passed: files.filter((f) => f.status === 'pass').length,
    needsClean: files.filter((f) => f.status === 'needs_clean').length,
    needsReview: files.filter((f) => f.status === 'needs_review').length,
    unverified: files.filter((f) => f.status === 'unverified').length,
    skipped: files.filter((f) => f.status === 'skipped').length,
    removed: files.reduce((sum, f) => sum + f.summary.removed, 0),
    blockers: files.reduce((sum, f) => sum + f.summary.blockers, 0),
    warnings: files.reduce((sum, f) => sum + f.summary.warnings, 0),
  }
  return { ok: files.every((f) => !f.blocked && f.status !== 'needs_clean'), summary, files }
}

/**
 * 递归收集目录内可审查的文档，按修改时间倒序。
 * @param {string} dir - 根目录。
 * @param {{maxFiles?:number, maxDepth?:number}} [options] - 选项。
 * @returns {string[]} 文件绝对路径。
 */
export function collectDocuments(dir, options = {}) {
  const root = resolve(String(dir))
  const maxFiles = Math.min(500, Math.max(1, Number(options.maxFiles ?? 80)))
  const maxDepth = Math.max(0, Number(options.maxDepth ?? 5))
  const found = []
  const visit = (current, depth) => {
    if (depth > maxDepth || found.length >= maxFiles * 3) return
    let items
    try {
      items = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const item of items) {
      if (found.length >= maxFiles * 3) return
      if (item.isSymbolicLink()) continue
      const full = join(current, item.name)
      if (item.isDirectory()) {
        if (IGNORE_DIRS.has(item.name) || item.name.startsWith('.')) continue
        visit(full, depth + 1)
      } else if (item.isFile() && isSupportedDocument(full)) {
        if (item.name.endsWith('.bak')) continue
        found.push(full)
      }
    }
  }
  visit(root, 0)
  return found
    .map((path) => {
      try {
        return { path, mtime: statSync(path).mtimeMs }
      } catch {
        return { path, mtime: 0 }
      }
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, maxFiles)
    .map((item) => item.path)
}

export function fileExists(filePath) {
  try {
    return existsSync(filePath) && statSync(filePath).isFile()
  } catch {
    return false
  }
}
