/**
 * 净稿 · 宿主半区。
 *
 * 四层防线：
 * 1. 系统提示词：开启后要求模型直接生成可外发的终稿，不写过程话术/操作说明/占位符。
 * 2. 写入后自动清理：write / edit / apply_patch 以及生成文档的 shell 工具执行后，自动审查并清理。
 * 3. 交付闸门：present 之前再次复检；仍有占位符、批注、修订、演讲者备注、隐藏表、PDF 残留等问题时拦截。
 * 4. 可回看、可回滚：每次改写前把原文件备份到 $DSH_HOME/dsh-jinggao/backups，支持工具或界面恢复。
 *
 * 开关默认关闭，状态与最近报告存在 $DSH_HOME/dsh-jinggao/state.json；不联网、不调用模型。
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { collectDocuments, documentKind, isSupportedDocument, processFiles } from './lib/engine.js'

export const name = 'dsh-jinggao'
export const inject = ['webServer', 'systemPrompt', 'tools']

const API_PREFIX = '/api/dsh-jinggao'
const VERSION = '0.1.1'
const WRITE_TOOLS = new Set(['write', 'edit'])
const SHELL_TOOLS = new Set(['bash', 'pwsh'])
const DOCUMENT_TOOLS = new Set(['document_convert', 'document_recalculate'])
const TRIGGER_TOOLS = new Set(['present'])
const SHELL_DOC_HINT = /(?:\.(?:md|markdown|mdown|html?|docx|pptx|xlsx|pdf)\b|python-docx|python-pptx|openpyxl|xlsxwriter|Document\s*\(|Presentation\s*\(|Workbook\s*\(|save\s*\(|另存为|导出|生成.*(?:文档|表格|演示|报告|PDF))/iu

const DEFAULT_STATE = Object.freeze({
  enabled: false,
  strictDelivery: true,
  author: '',
})

function dataDir() {
  const home = process.env.DSH_HOME
    ?? (process.env.DSH_PROFILE_DIR === undefined ? undefined : dirname(process.env.DSH_PROFILE_DIR))
    ?? join(homedir(), '.dsh')
  return join(home, 'dsh-jinggao')
}

function normalizeState(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    enabled: source.enabled === true,
    strictDelivery: source.strictDelivery !== false,
    author: typeof source.author === 'string' ? source.author.slice(0, 80) : '',
    updatedAt: typeof source.updatedAt === 'number' ? source.updatedAt : 0,
    recent: Array.isArray(source.recent) ? source.recent.filter((r) => r !== null && typeof r === 'object').slice(0, 20) : [],
    backups: Array.isArray(source.backups)
      ? source.backups.filter((r) => r !== null && typeof r === 'object' && typeof r.path === 'string' && typeof r.backup === 'string').slice(-60)
      : [],
  }
}

function isLoopbackHost(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4 && parts[0] === '127' && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)
}

function isLocalRequest(request) {
  const raw = String(request.socket?.remoteAddress ?? '').toLowerCase()
  const remote = raw.startsWith('::ffff:') ? raw.slice(7) : raw
  if (!(remote === '::1' || isLoopbackHost(remote))) return false
  const host = request.headers.host
  if (typeof host !== 'string') return false
  let hostUrl
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (!isLoopbackHost(hostUrl.hostname)) return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

function writeJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 32 * 1024) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  const parsed = JSON.parse(text)
  return parsed !== null && typeof parsed === 'object' ? parsed : {}
}

function textBlock(value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
}

function compactFinding(finding) {
  return {
    severity: finding.severity,
    code: finding.code,
    category: finding.category,
    message: finding.message,
    before: typeof finding.before === 'string' ? finding.before.slice(0, 180) : undefined,
    after: typeof finding.after === 'string' ? finding.after.slice(0, 120) : undefined,
    location: finding.location,
  }
}

function compactFile(file) {
  return {
    path: file.path,
    name: file.name,
    format: file.format,
    status: file.status,
    blocked: file.blocked === true,
    changed: file.changed === true,
    applied: file.applied === true,
    wouldChange: file.wouldChange === true,
    unverified: file.unverified === true,
    backupPath: file.backupPath,
    summary: file.summary,
    findings: (file.findings ?? []).slice(0, 48).map(compactFinding),
  }
}

function compactResult(result) {
  return {
    ok: result.ok,
    summary: result.summary,
    files: (result.files ?? []).map(compactFile),
  }
}

/** 工具返回值必须是严格 JSON：去掉 undefined 字段，避免宿主校验报 not lossless JSON。 */
function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value))
}

function blockReason(files) {
  const lines = ['净稿：present 已拦截。以下文件仍未达到可外发终稿标准：']
  for (const file of files) {
    const blockers = (file.findings ?? []).filter((f) => f.severity === 'blocker')
    if (blockers.length === 0) continue
    lines.push(`- ${file.name}（${file.path}）`)
    for (const finding of blockers.slice(0, 6)) {
      const where = finding.location ? `[${finding.location}] ` : ''
      const before = finding.before ? `：“${finding.before}”` : ''
      lines.push(`  · ${where}${finding.message}${before}`)
    }
    if (blockers.length > 6) lines.push(`  · 另有 ${blockers.length - 6} 项，详见 jinggao_finalize 报告`)
  }
  lines.push('请按报告修复：补齐真实内容或删除未完成的占位、清理批注/修订/演讲者备注/隐藏工作表、从干净源重新导出 PDF 后，调用 jinggao_finalize 复检，再重新 present。不要把被拦截的版本说成已通过。')
  return lines.join('\n')
}

export function apply(ctx) {
  const directory = dataDir()
  const statePath = join(directory, 'state.json')
  const backupDir = join(directory, 'backups')
  let state = normalizeState(undefined)
  let recentCounter = 0

  try {
    if (existsSync(statePath)) {
      const raw = readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '')
      state = normalizeState(JSON.parse(raw))
    }
  } catch (error) {
    ctx.logger?.warn?.(`dsh-jinggao: 状态载入失败，改用默认值：${String(error?.message ?? error)}`)
  }

  const save = () => {
    try {
      mkdirSync(directory, { recursive: true })
      const temp = `${statePath}.tmp`
      writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8')
      renameSync(temp, statePath)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-jinggao: 状态写入失败：${String(error?.message ?? error)}`)
    }
  }

  const backupsFor = (sessionId) => {
    if (typeof sessionId !== 'string' || sessionId === '') return state.backups
    return state.backups.filter((item) => item.sessionId === sessionId || typeof item.sessionId !== 'string' || item.sessionId === '')
  }

  const publicState = (sessionId) => {
    const pool = backupsFor(sessionId)
    const latest = pool[pool.length - 1]
    return {
      enabled: state.enabled,
      strictDelivery: state.strictDelivery,
      author: state.author,
      version: VERSION,
      backupCount: pool.length,
      backup: latest === undefined ? null : {
        name: basename(latest.path),
        path: latest.path,
        at: latest.at,
        source: latest.source,
      },
      updatedAt: state.updatedAt,
    }
  }

  const patchState = (patch, sessionId) => {
    if (typeof patch?.enabled === 'boolean') state.enabled = patch.enabled
    if (typeof patch?.strictDelivery === 'boolean') state.strictDelivery = patch.strictDelivery
    if (typeof patch?.author === 'string') state.author = patch.author.slice(0, 80)
    state.updatedAt = Date.now()
    save()
    return publicState(sessionId)
  }

  const cwdOf = (agent) => {
    try {
      const session = agent?.session
      if (session?.header?.cwd) return session.header.cwd
      const wd = ctx.get?.('workingDirectory')
      if (wd !== undefined && session !== undefined) return wd.get(session)
    } catch {
      // 回落到进程目录。
    }
    return process.cwd()
  }

  const resolveFrom = (baseDir, value) => (isAbsolute(value) ? resolve(value) : resolve(baseDir, value))

  const agentForSession = (sessionId) => {
    if (typeof sessionId !== 'string' || sessionId === '') return undefined
    try {
      return ctx.get?.('agents')?.get(sessionId)
    } catch {
      return undefined
    }
  }

  const recordResult = (result, source, sessionId) => {
    const now = Date.now()
    for (const file of result.files ?? []) {
      if (typeof file.backupPath === 'string' && file.backupPath !== '') {
        state.backups.push({
          path: file.path,
          backup: file.backupPath,
          at: now,
          source,
          sessionId: typeof sessionId === 'string' ? sessionId : '',
        })
      }
    }
    state.backups = state.backups.slice(-60)
    recentCounter += 1
    const entry = {
      id: `r-${now.toString(36)}-${recentCounter.toString(36)}`,
      at: now,
      source,
      sessionId: typeof sessionId === 'string' ? sessionId : '',
      summary: result.summary,
      files: (result.files ?? []).slice(0, 12).map(compactFile),
    }
    state.recent.unshift(entry)
    state.recent = state.recent.slice(0, 20)
    state.updatedAt = now
    save()
    return entry
  }

  const recentFor = (sessionId) => {
    const list = typeof sessionId === 'string' && sessionId !== ''
      ? state.recent.filter((entry) => entry.sessionId === sessionId || entry.sessionId === '')
      : state.recent
    return list.slice(0, 12)
  }

  const expandTargets = (rawPaths, baseDir) => {
    const files = []
    const missing = []
    for (const raw of rawPaths ?? []) {
      if (typeof raw !== 'string' || raw.trim() === '') continue
      const absolute = resolveFrom(baseDir, raw.trim())
      try {
        const stat = statSync(absolute)
        if (stat.isDirectory()) files.push(...collectDocuments(absolute, { maxFiles: 100 }))
        else files.push(absolute)
      } catch {
        files.push(absolute)
        missing.push(absolute)
      }
    }
    return [...new Set(files)]
  }

  const runPaths = (paths, options = {}) => {
    const write = options.write !== false
    const result = processFiles(paths, {
      write,
      strict: state.strictDelivery,
      author: state.author,
      backupDir,
    })
    recordResult(result, options.source ?? 'tool', options.sessionId)
    return result
  }

  const restoreBackup = (path, sessionId) => {
    let record
    if (typeof path === 'string' && path !== '') {
      const absolute = resolve(path)
      for (let i = state.backups.length - 1; i >= 0; i -= 1) {
        if (state.backups[i].path === absolute) {
          record = state.backups[i]
          break
        }
      }
    } else {
      const pool = backupsFor(sessionId)
      record = pool[pool.length - 1]
    }
    if (record === undefined) throw new Error(path ? `没有找到 ${path} 的备份` : '还没有可恢复的备份')
    if (!existsSync(record.backup)) throw new Error(`备份文件不存在：${record.backup}`)
    mkdirSync(dirname(record.path), { recursive: true })
    copyFileSync(record.backup, record.path)
    state.backups = state.backups.filter((item) => item !== record)
    const now = Date.now()
    state.updatedAt = now
    recentCounter += 1
    const sid = typeof sessionId === 'string' && sessionId !== '' ? sessionId : (record.sessionId ?? '')
    const restoredFile = {
      path: record.path,
      name: basename(record.path),
      format: documentKind(record.path)?.format ?? '其他',
      status: 'restored',
      blocked: false,
      changed: false,
      applied: false,
      wouldChange: false,
      unverified: false,
      summary: { removed: 0, blockers: 0, warnings: 1, infos: 0 },
      findings: [{
        severity: 'warning',
        code: 'restored-from-backup',
        category: 'restore',
        message: '该文件已恢复到清理前版本，需重新复检',
        location: '备份恢复',
      }],
    }
    state.recent.unshift({
      id: `r-${now.toString(36)}-${recentCounter.toString(36)}`,
      at: now,
      source: 'restore',
      sessionId: sid,
      summary: { files: 1, cleaned: 0, passed: 0, needsClean: 1, needsReview: 0, unverified: 0, skipped: 0, removed: 0, blockers: 0, warnings: 1 },
      files: [restoredFile],
    })
    state.recent = state.recent.slice(0, 20)
    save()
    return { path: record.path, name: basename(record.path), from: record.backup, at: now }
  }

  // ── 提示词：只在开关开启时出现 ───────────────────────────────────────────
  const policyText = () => {
    if (!state.enabled) return ''
    return [
      '## 净稿 · 对外定稿模式（已开启）',
      '',
      '从当前步骤起，你写出的 Markdown、Word、Excel、PowerPoint、HTML、PDF 都是**直接对外发送的最终稿**，不是草稿、过程稿或“给用户再加工”的半成品。若当前输出模式禁止写文件，以输出模式为准。',
      '',
      '### 成稿里不要出现',
      '- 对话式过程话术：“根据您提供的资料”“按照您的要求”“本报告旨在”“以下是整理后的版本”“希望对您有帮助”“如需修改请告诉我”等。',
      '- AI 身份/生成声明：模型名、工具名、库名、提示词、生成时间线、“本文由 AI 生成，仅供参考/请核实”等。',
      '- 针对本文件的操作说明：复制、粘贴、下载、在 Word/WPS/Excel/PPT 中打开、替换占位符、按实际需求修改、另存为等。除非用户要交付的正是介绍某产品操作流程的手册，且操作对象不是这份文件本身。',
      '- 未完成标记：TODO、TBD、【此处填写】、“待补充”“请自行填写”等。缺事实时先检索/计算或省略，不编造，也不把缺口留给读者。',
      '- 内部交付痕迹：批注、修订、隐藏文字、演讲者备注、隐藏工作表、草稿状态、默认作者/生成库等文档属性。',
      '- 文件定位/编制过程小节：不要写“文件定位”“编制说明”“修订说明”“对应反馈：…”“核对依据：…”“编制日期：响应某条反馈”等交代文件身份、编写缘由或反馈来源的提示框、页眉或章节；也不要加“修订建议稿/送审稿/征求意见稿”等状态副标题。',
      '- 数据拼装说明：不要写“某字段取自 X、某数值取自 Y”来解释文档是怎么拼出来的；有溯源价值的来源用简洁的“数据来源：…”或脚注保留。',
      '- 提交前的内部待办：不要把“正式提交前，某口径/定义/公差应由多部门共同确认，并与其它文件保持同一数据源”等协作、校对、送审待办写进成稿；这些只放在给用户的聊天说明或交付前自行落实。',
      '',
      '### 必须保留',
      '- 真正支撑决策的内容：结论、事实、数据、日期、口径、来源引用、署名机构（用户指定时）与必要的风险/合规提示。不要为了“去 AI 味”删掉有事实或法律价值的免责声明、引用和限制条件。',
      '- 用户原始材料中的专有名词、术语、数字与格式要求。',
      '',
      '### 交付流程',
      '1. 直接按最终稿标准撰写和生成文件；Markdown/HTML 的文字、Office 正文与表格/幻灯片文字、文件名都应当是成品口吻。',
      '2. 生成或修改文件后，调用 `jinggao_finalize({ paths: [...] })` 做一次净稿复检。插件也会在 write/edit/apply_patch 及文档生成命令后自动清理。',
      '3. 若报告有 blockers：逐个补齐真实内容或删掉无价值的占位/过程内容，再复检；不要绕过，也不要在给用户的回复里宣称“已通过审核”。',
      '4. blockers 清零后再调用 `present` 交付。present 前会再次清理并可拦截不合格文件。若被拦截，按原因修复后重试；确实无法补齐时，明确说明缺什么，不把过程稿冒充终稿。',
      '5. 净稿只负责把成稿做成可外发的成品，不替代事实核查、专业审阅或特定机构的合规审批；不要承诺“保证过审”。',
      '',
      `当前严格交付闸门：${state.strictDelivery ? '开启（批注/修订/备注/隐藏表也会拦截）' : '关闭（这些项目仅警告）'}。`,
    ].join('\n')
  }

  ctx.systemPrompt.section({
    name: 'jinggao-clean-delivery',
    order: 642,
    text: () => policyText(),
  })

  // ── 工具 ────────────────────────────────────────────────────────────────
  ctx.tools.register({
    name: 'jinggao_status',
    description: '查看「净稿」对外定稿开关、严格闸门状态、最近一次自动清理/拦截的摘要。只有开关开启时才会自动清理与拦截 present。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => textBlock(value) },
    execute: async () => ({
      ...publicState(),
      recent: recentFor('').slice(0, 3).map((entry) => ({
        at: new Date(entry.at).toISOString(),
        source: entry.source,
        summary: entry.summary,
        files: entry.files.map((file) => ({ name: file.name, status: file.status, summary: file.summary })),
      })),
      supportedFormats: ['Markdown (.md/.markdown)', 'Word (.docx)', 'Excel (.xlsx)', 'PowerPoint (.pptx)', 'HTML (.html/.htm)', 'PDF (.pdf)'],
    }),
  })

  ctx.tools.register({
    name: 'jinggao_finalize',
    description: '净稿：审查并清理成稿文件中的过程话术、针对本文件的操作说明、AI 声明、草稿标记与文档元数据；占位符、批注、修订、演讲者备注、隐藏工作表、PDF 残留会进入 blockers。mode=fix（默认）直接清理，mode=check 只检查不改文件。相对路径按当前会话工作目录解析。',
    parameters: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: '要检查/清理的文件或目录路径；支持 .md .markdown .html .htm .docx .xlsx .pptx .pdf。',
        },
        mode: { type: 'string', enum: ['fix', 'check'], default: 'fix', description: 'fix=清理并写回（写前自动备份）；check=只读审查。' },
      },
      required: ['paths'],
      additionalProperties: false,
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => textBlock(value) },
    execute: async (args, exec) => {
      const mode = args?.mode === 'check' ? 'check' : 'fix'
      const rawPaths = Array.isArray(args?.paths) ? args.paths.filter((p) => typeof p === 'string' && p.trim() !== '') : []
      if (rawPaths.length === 0) throw new Error('paths 不能为空')
      const baseDir = cwdOf(exec?.agent)
      const files = expandTargets(rawPaths, baseDir)
      if (files.length === 0) throw new Error('没有找到可审查的文件')
      const result = runPaths(files, {
        write: mode === 'fix',
        source: mode === 'check' ? 'check' : 'tool',
        sessionId: exec?.agent?.id === undefined ? '' : String(exec.agent.id),
      })
      return jsonSafe({
        enabled: state.enabled,
        mode,
        ...compactResult(result),
      })
    },
  })

  ctx.tools.register({
    name: 'jinggao_restore',
    description: '净稿：从净稿自动备份中恢复某个文件；省略 path 时恢复当前会话最近一次清理前的版本（无会话上下文时为全局最近一次）。只恢复净稿自己生成的备份。恢复后会生成一条“已恢复，需重新复检”的报告。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: '要恢复的文件路径（建议绝对路径）；省略则恢复最近一次。' } },
      additionalProperties: false,
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => textBlock(value) },
    execute: async (args, exec) => {
      const raw = typeof args?.path === 'string' && args.path.trim() !== '' ? args.path.trim() : undefined
      const absolute = raw === undefined ? undefined : resolveFrom(cwdOf(exec?.agent), raw)
      const sessionId = exec?.agent?.id === undefined ? '' : String(exec.agent.id)
      const restored = restoreBackup(absolute, sessionId)
      return { ok: true, restored, remainingBackups: backupsFor(sessionId).length }
    },
  })

  // ── 自动清理：写入/编辑/打补丁/命令生成文档后 ───────────────────────────
  const snapshotDocs = (dir) => {
    const map = new Map()
    for (const path of collectDocuments(dir, { maxFiles: 120 })) {
      try {
        const stat = statSync(path)
        map.set(path, `${stat.mtimeMs}:${stat.size}`)
      } catch {
        // 忽略瞬时文件。
      }
    }
    return map
  }

  const changedFromSnapshot = (before, dir) => {
    const changed = []
    for (const path of collectDocuments(dir, { maxFiles: 120 })) {
      let sig
      try {
        const stat = statSync(path)
        sig = `${stat.mtimeMs}:${stat.size}`
      } catch {
        continue
      }
      if (before.get(path) !== sig) changed.push(path)
    }
    return changed
  }

  const patchTargets = (input, baseDir) => {
    if (typeof input !== 'string') return []
    const paths = []
    const re = /^\*\*\*\s+(?:Add File|Update File|Move to):\s+(.+?)\s*$/gm
    let m
    while ((m = re.exec(input)) !== null) {
      const path = resolveFrom(baseDir, m[1].trim())
      if (isSupportedDocument(path)) paths.push(path)
    }
    return [...new Set(paths)]
  }

  ctx.on('tools/execute', async (exec, next) => {
    const activeBefore = state.enabled
    if (!activeBefore) return next()
    const toolName = String(exec?.name ?? '')
    const args = exec?.arguments !== null && typeof exec?.arguments === 'object' ? exec.arguments : {}
    const sessionId = exec?.agent?.id === undefined ? '' : String(exec.agent.id)
    const baseDir = cwdOf(exec?.agent)
    let shellWatch
    if (SHELL_TOOLS.has(toolName) && SHELL_DOC_HINT.test(String(args.command ?? ''))) {
      const workdir = typeof args.workdir === 'string' && args.workdir.trim() !== '' ? resolveFrom(baseDir, args.workdir) : baseDir
      try {
        shellWatch = { dir: workdir, before: snapshotDocs(workdir) }
      } catch {
        shellWatch = undefined
      }
    } else if (DOCUMENT_TOOLS.has(toolName)) {
      try {
        shellWatch = { dir: baseDir, before: snapshotDocs(baseDir) }
      } catch {
        shellWatch = undefined
      }
    }
    const result = await next()
    if (!state.enabled || result?.isError === true) return result
    try {
      let targets = []
      let source = 'auto'
      if (WRITE_TOOLS.has(toolName)) {
        const raw = args.file_path ?? args.path
        if (typeof raw === 'string' && raw.trim() !== '') {
          const absolute = resolveFrom(baseDir, raw.trim())
          if (isSupportedDocument(absolute)) targets = [absolute]
        }
      } else if (toolName === 'apply_patch') {
        targets = patchTargets(args.input, baseDir)
      } else if (shellWatch !== undefined) {
        targets = changedFromSnapshot(shellWatch.before, shellWatch.dir).filter((p) => isSupportedDocument(p))
        source = 'auto-shell'
      }
      if (targets.length > 0) runPaths(targets, { write: true, source, sessionId })
    } catch (error) {
      ctx.logger?.warn?.(`dsh-jinggao: 自动清理失败：${String(error?.message ?? error)}`)
    }
    return result
  })

  // ── 交付闸门：present 之前再清理/复检，仍有阻断项就拒绝交付 ───────────────
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!state.enabled || exec?.name !== 'present' || !TRIGGER_TOOLS.has(exec.name)) return next()
    const args = exec?.arguments !== null && typeof exec?.arguments === 'object' ? exec.arguments : {}
    const files = Array.isArray(args.files) ? args.files : []
    const baseDir = cwdOf(exec?.agent)
    const sessionId = exec?.agent?.id === undefined ? '' : String(exec.agent.id)
    const targets = []
    for (const item of files) {
      const raw = typeof item === 'string' ? item : item?.path
      if (typeof raw !== 'string' || raw.trim() === '') continue
      const absolute = resolveFrom(baseDir, raw.trim())
      if (isSupportedDocument(absolute)) targets.push(absolute)
    }
    if (targets.length === 0) return next()
    let result
    try {
      result = runPaths([...new Set(targets)], { write: true, source: 'present', sessionId })
    } catch (error) {
      return {
        kind: 'deny',
        reason: `净稿：交付前复检失败，未放行 present：${String(error?.message ?? error)}。请先修复文件并用 jinggao_finalize(mode="check") 复查。`,
      }
    }
    const blocked = result.files.filter((file) => file.blocked === true)
    if (blocked.length > 0) return { kind: 'deny', reason: blockReason(blocked) }
    return next()
  })

  // ── 仅回环 HTTP 路由：输入框工具栏与审计面板 ─────────────────────────────
  const handler = async (req, res) => {
    if (!isLocalRequest(req)) {
      writeJson(res, 403, { ok: false, error: 'forbidden: loopback-only' })
      return
    }
    let url
    try {
      // 仅作路径解析用的虚拟基址，不会发起网络请求；用 localhost 避免静态扫描把回环解析误判为外连。
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      writeJson(res, 400, { ok: false, error: 'bad url' })
      return
    }
    const route = url.pathname.slice(API_PREFIX.length) || '/'
    try {
      if (req.method === 'GET' && route === '/state') {
        const sessionId = url.searchParams.get('session') ?? ''
        writeJson(res, 200, { ok: true, state: publicState(sessionId), recent: recentFor(sessionId) })
        return
      }
      if (req.method === 'POST' && route === '/state') {
        const body = await readJsonBody(req)
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        writeJson(res, 200, { ok: true, state: patchState(body, sessionId) })
        return
      }
      if (req.method === 'POST' && route === '/audit') {
        const body = await readJsonBody(req)
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        const agent = agentForSession(sessionId)
        const baseDir = cwdOf(agent)
        const docs = collectDocuments(baseDir, { maxFiles: 30 })
        const mode = state.enabled ? 'fix' : 'check'
        if (docs.length === 0) {
          writeJson(res, 200, { ok: true, mode, scanned: 0, message: '工作目录中没有找到支持的文档', state: publicState(sessionId), recent: recentFor(sessionId) })
          return
        }
        const result = runPaths(docs, {
          write: mode === 'fix',
          source: mode === 'fix' ? 'scan' : 'check',
          sessionId,
        })
        writeJson(res, 200, { ok: true, mode, scanned: docs.length, result: compactResult(result), state: publicState(sessionId), recent: recentFor(sessionId) })
        return
      }
      if (req.method === 'POST' && route === '/restore') {
        const body = await readJsonBody(req)
        const raw = typeof body.path === 'string' && body.path !== '' ? body.path : undefined
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        const absolute = raw === undefined ? undefined : resolveFrom(cwdOf(agentForSession(sessionId)), raw)
        const restored = restoreBackup(absolute, sessionId)
        writeJson(res, 200, { ok: true, restored, state: publicState(sessionId), recent: recentFor(sessionId) })
        return
      }
      writeJson(res, 404, { ok: false, error: `unknown route: ${route}` })
    } catch (error) {
      writeJson(res, 500, { ok: false, error: String(error?.message ?? error) })
    }
  }

  const disposeRoute = ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler })
  ctx.effect(() => () => {
    try {
      disposeRoute()
    } catch {
      // 已随宿主卸载。
    }
  }, 'dsh-jinggao: routes')
}
