import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { apply } from '../index.js'

/**
 * 以真实 apply() 挂载宿主半区，用内存路由/工具注册表模拟 Cordis，验证不依赖 GUI 登录态的完整流程。
 */
function makeHost() {
  const dir = mkdtempSync(join(tmpdir(), 'jinggao-host-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const tools = new Map()
  const listeners = new Map()
  const sections = []
  const routes = []
  const agent = { id: 'session-host-test', session: { header: { cwd: dir } } }
  const services = {
    agents: { get: (id) => (id === agent.id ? agent : undefined) },
    workingDirectory: { get: () => dir },
  }
  const ctx = {
    logger: { warn: () => {} },
    get: (name) => services[name],
    systemPrompt: { section: (section) => { sections.push(section); return () => {} } },
    tools: { register: (tool) => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    on: (event, listener) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {}
    },
    webServer: { register: (route) => { routes.push(route); return () => {} } },
    effect: (fn) => fn(),
  }
  apply(ctx)
  const cleanup = () => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(dir, { recursive: true, force: true })
  }
  return { dir, tools, listeners, sections, routes, agent, cleanup }
}

async function callRoute(host, method, suffix, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload === '' ? [] : [Buffer.from(payload, 'utf8')])
  req.method = method
  req.url = `/api/dsh-jinggao${suffix}`
  req.headers = { host: '127.0.0.1:7184', origin: 'http://127.0.0.1:7184', ...headers }
  req.socket = { remoteAddress: '127.0.0.1' }
  let status = 0
  let text = ''
  const res = {
    writeHead: (code) => { status = code },
    end: (chunk) => { text += chunk === undefined ? '' : String(chunk) },
  }
  await host.routes[0].handler(req, res)
  return { status, body: JSON.parse(text) }
}

async function waterfall(host, event, args, fallback) {
  const list = host.listeners.get(event) ?? []
  let index = 0
  const next = async () => {
    if (index >= list.length) return fallback()
    const listener = list[index]
    index += 1
    return listener(...args, next)
  }
  return next()
}

test('host wiring: switch, prompt, auto-clean after write, present gate, check tool, audit API and restore', async (t) => {
  const host = makeHost()
  t.after(host.cleanup)

  assert.equal(host.sections.length, 1)
  assert.equal(host.sections[0].text(), '', 'prompt section is empty while switch is off')
  assert.deepEqual([...host.tools.keys()].sort(), ['jinggao_finalize', 'jinggao_restore', 'jinggao_status'])

  const initial = await callRoute(host, 'GET', `/state?session=${host.agent.id}`)
  assert.equal(initial.status, 200)
  assert.equal(initial.body.state.enabled, false)
  const forbidden = await callRoute(host, 'GET', '/state', undefined, { origin: 'http://evil.example' })
  assert.equal(forbidden.status, 403)

  const toggled = await callRoute(host, 'POST', '/state', { enabled: true })
  assert.equal(toggled.body.state.enabled, true)
  assert.match(host.sections[0].text(), /对外定稿模式（已开启）/)

  // 模拟 write 工具：next() 落盘脏稿，tools/execute 包装层在返回前自动清理并备份。
  const md = join(host.dir, 'public.md')
  const dirty = '# 年度简报\n\n根据您提供的资料，营收 100 万元。\n\n以上内容由AI生成，仅供参考。\n\n## 使用说明\n\n您可以复制以下内容到 Word 中。\n\n数据来源：经审计的财务报表。\n'
  const writeResult = await waterfall(host, 'tools/execute', [{ name: 'write', arguments: { file_path: md }, agent: host.agent }], async () => {
    writeFileSync(md, dirty, 'utf8')
    return { isError: false, value: { ok: true } }
  })
  assert.equal(writeResult.isError, false)
  const autoCleaned = readFileSync(md, 'utf8')
  assert.match(autoCleaned, /^# 年度简报\n\n营收 100 万元。\n\n数据来源：经审计的财务报表。\n$/)
  assert.ok(existsSync(join(host.dir, 'dsh-jinggao', 'state.json')))
  const stateAfterWrite = await callRoute(host, 'GET', `/state?session=${host.agent.id}`)
  assert.equal(stateAfterWrite.body.recent[0].source, 'auto')
  assert.equal(stateAfterWrite.body.recent[0].files[0].status, 'cleaned')
  assert.equal(stateAfterWrite.body.state.backupCount, 1)

  // present 前闸门：已清理 → 放行，且不会重复备份。
  const presentAllow = await waterfall(host, 'tools/pre-execute', [{
    name: 'present', arguments: { files: [{ path: 'public.md' }] }, agent: host.agent,
  }], async () => ({ kind: 'allow' }))
  assert.equal(presentAllow.kind, 'allow')
  assert.equal(readFileSync(md, 'utf8'), autoCleaned)

  // 新写一份仍有占位符的文档：自动清理去掉可去的话术，但保留占位符并阻断 present。
  const draft = join(host.dir, 'draft.md')
  await waterfall(host, 'tools/execute', [{ name: 'write', arguments: { file_path: draft }, agent: host.agent }], async () => {
    writeFileSync(draft, '# 经营结果\n\n营收 100 万元。\n\n待补充\n\n注：以上内容由AI生成，仅供参考。\n', 'utf8')
    return { isError: false, value: { ok: true } }
  })
  const draftText = readFileSync(draft, 'utf8')
  assert.match(draftText, /待补充/)
  assert.doesNotMatch(draftText, /以上内容由AI生成/)
  const presentDeny = await waterfall(host, 'tools/pre-execute', [{
    name: 'present', arguments: { files: [{ path: 'draft.md' }] }, agent: host.agent,
  }], async () => ({ kind: 'allow' }))
  assert.equal(presentDeny.kind, 'deny')
  assert.match(presentDeny.reason, /present 已拦截/)
  assert.match(presentDeny.reason, /待补充/)
  assert.match(presentDeny.reason, /draft\.md/)

  // 读取报告与只读检查工具。
  const check = await host.tools.get('jinggao_finalize').execute({ paths: ['draft.md'], mode: 'check' }, { agent: host.agent })
  assert.deepEqual(JSON.parse(JSON.stringify(check)), check, 'tool result must be lossless JSON (no undefined values)')
  assert.equal(check.mode, 'check')
  assert.equal(check.files[0].status, 'needs_review')
  assert.equal(check.files[0].blocked, true)
  assert.ok(check.files[0].findings.some((f) => f.code === 'placeholder-action-zh'))

  // 面板“复检最近的文档”路由：扫描宿主注入的会话工作目录。
  const audit = await callRoute(host, 'POST', '/audit', { sessionId: host.agent.id })
  assert.equal(audit.status, 200)
  assert.equal(audit.body.scanned, 2)
  assert.equal(audit.body.recent[0].source, 'scan')
  assert.equal(audit.body.result.summary.needsReview, 1)

  // 恢复上一次清理：最新备份属于 draft.md；先确认备份与原稿（含 AI 声明）一致。
  const beforeRestore = await callRoute(host, 'GET', '/state')
  const latestFile = beforeRestore.body.recent[0].files.find((file) => file.name === 'draft.md')
  assert.ok(latestFile)
  const lastCleanupEntry = stateAfterWrite.body.recent[0]
  void lastCleanupEntry
  // 直接读宿主状态文件，取最新备份索引对应的文件。
  const rawState = JSON.parse(readFileSync(join(host.dir, 'dsh-jinggao', 'state.json'), 'utf8'))
  const lastBackup = rawState.backups[rawState.backups.length - 1]
  const backupText = readFileSync(lastBackup.backup, 'utf8')
  const restore = await callRoute(host, 'POST', '/restore', { sessionId: host.agent.id })
  assert.equal(restore.status, 200)
  assert.equal(restore.body.restored.path, lastBackup.path)
  assert.equal(restore.body.restored.name, 'draft.md')
  assert.equal(readFileSync(lastBackup.path, 'utf8'), backupText)
  assert.equal(restore.body.state.backupCount, rawState.backups.length - 1)
  assert.equal(restore.body.recent[0].source, 'restore')
  assert.equal(restore.body.recent[0].files[0].status, 'restored')
  assert.ok(restore.body.recent[0].files[0].findings.some((finding) => finding.code === 'restored-from-backup'))
  const afterRestore = await callRoute(host, 'GET', `/state?session=${host.agent.id}`)
  assert.equal(afterRestore.body.recent[0].source, 'restore')
  assert.equal(afterRestore.body.state.backupCount, rawState.backups.length - 1)
  assert.ok(afterRestore.body.state.backup === null || afterRestore.body.state.backup.name !== 'draft.md')

  // 关闭后提示词消失，闸门与自动清理不再介入。
  const off = await callRoute(host, 'POST', '/state', { enabled: false })
  assert.equal(off.body.state.enabled, false)
  assert.equal(host.sections[0].text(), '')
  const offTarget = join(host.dir, 'off.md')
  await waterfall(host, 'tools/execute', [{ name: 'write', arguments: { file_path: offTarget }, agent: host.agent }], async () => {
    writeFileSync(offTarget, '以上内容由AI生成，仅供参考。\n', 'utf8')
    return { isError: false, value: { ok: true } }
  })
  assert.equal(readFileSync(offTarget, 'utf8'), '以上内容由AI生成，仅供参考。\n')
  const presentOff = await waterfall(host, 'tools/pre-execute', [{
    name: 'present', arguments: { files: [{ path: 'off.md' }] }, agent: host.agent,
  }], async () => ({ kind: 'allow' }))
  assert.equal(presentOff.kind, 'allow')
  // 总开关关闭时，“复检”面板按钮只读，不能偷偷写回或清理文件。
  const readOnlyAudit = await callRoute(host, 'POST', '/audit', { sessionId: host.agent.id })
  assert.equal(readOnlyAudit.status, 200)
  assert.equal(readOnlyAudit.body.mode, 'check')
  assert.ok(readOnlyAudit.body.scanned >= 1)
  assert.equal(readFileSync(offTarget, 'utf8'), '以上内容由AI生成，仅供参考。\n')
})
