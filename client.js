/**
 * 净稿 · 浏览器半区。
 *
 * 输入框工具行左侧的一枚紧凑开关 + 审计浮层：
 * - 主按钮：开/关“对外定稿”；
 * - 右侧小箭头：打开最近审查，查看已清理项与阻断项，可复检最近文档、恢复上次清理。
 * 数据只走当前 GUI 的仅回环路由 /api/dsh-jinggao/*，不访问外网。
 */

window.__ModuleLoader__.load({
  id: 'dsh-jinggao',
  factory: (require) => {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const NS = 'dsh-jinggao'
    const SLOT = 'conversation.input.left'
    const ENTRY_ID = 'jinggao'
    const API = {
      state: 'api/dsh-jinggao/state',
      audit: 'api/dsh-jinggao/audit',
      restore: 'api/dsh-jinggao/restore',
    }
    const PLUGIN_VERSION = '0.1.0'
    const CSS_TAG_ID = `${NS}.css`
    const FETCH_TIMEOUT_MS = 20000
    const POLL_MS = 2600

    const CSS = [
      '.dsjg_host{display:inline-flex;align-items:center;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;white-space:nowrap;transition:background .15s ease,border-color .15s ease,color .15s ease;max-width:100%}',
      '.dsjg_host[data-on=true]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 50%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 11%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary)}',
      '.dsjg_toggle{appearance:none;font:inherit;border:0;background:0 0;color:inherit;display:inline-flex;align-items:center;gap:5px;padding:2px 5px 2px 9px;border-radius:999px 0 0 999px;cursor:pointer;min-width:0}',
      '.dsjg_toggle:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsjg_toggle:focus-visible,.dsjg_more:focus-visible,.dsjg_btn:focus-visible,.dsjg_switch:focus-visible,.dsjg_x:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dsjg_host[data-on=true] .dsjg_toggle{color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.dsjg_glyph{display:inline-flex;flex:none}',
      '.dsjg_label{letter-spacing:.02em}',
      '.dsjg_state{font-weight:400;color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '.dsjg_host[data-on=true] .dsjg_state{color:var(--dsw-alias-brand-primary)}',
      '.dsjg_more{appearance:none;font:inherit;border:0;border-left:.5px solid var(--dsw-alias-border-l1);background:0 0;color:inherit;display:inline-flex;align-items:center;gap:3px;padding:2px 7px 2px 6px;border-radius:0 999px 999px 0;cursor:pointer;flex:none}',
      '.dsjg_more:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsjg_caret{font-size:9px;opacity:.7;line-height:1}',
      '.dsjg_badge{display:inline-flex;align-items:center;justify-content:center;min-width:15px;height:15px;box-sizing:border-box;padding:0 4px;border-radius:999px;background:var(--dsw-alias-state-error-primary);color:#fff;font-size:10px;font-weight:600;line-height:15px;font-variant-numeric:tabular-nums}',
      // panel
      '.dsjg_panel{position:fixed;z-index:1500;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:12px 13px 11px;border-radius:13px;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow:hidden;background-color:var(--dsw-alias-bg-layer-1,#24262a);background-image:linear-gradient(180deg,var(--dsw-specific-menu,var(--dsw-alias-bg-overlay,transparent)),var(--dsw-specific-menu,var(--dsw-alias-bg-overlay,transparent)));backdrop-filter:var(--dsw-menu-backdrop-filter,blur(16px) saturate(1.15));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,blur(16px) saturate(1.15));box-shadow:0 16px 42px rgba(0,0,0,.34),0 0 0 .5px rgba(0,0,0,.22);animation:dsjg-in .16s ease}',
      '@keyframes dsjg-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}',
      '.dsjg_head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
      '.dsjg_titleWrap{display:flex;align-items:center;gap:7px;min-width:0}',
      '.dsjg_title{font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary);letter-spacing:.02em}',
      '.dsjg_ver{font-size:10px;color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 5px;line-height:15px}',
      '.dsjg_x{appearance:none;font:inherit;font-size:16px;line-height:18px;border:0;background:0 0;color:var(--dsw-alias-label-tertiary);cursor:pointer;border-radius:6px;padding:0 5px;flex:none}',
      '.dsjg_x:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsjg_lede{color:var(--dsw-alias-label-tertiary);margin-top:-4px;overflow-wrap:anywhere}',
      '.dsjg_card{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l1)}',
      '.dsjg_switchRow{display:flex;align-items:center;justify-content:space-between;gap:12px}',
      '.dsjg_switchText{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.dsjg_switchName{color:var(--dsw-alias-label-primary);font-weight:550}',
      '.dsjg_switchDesc{color:var(--dsw-alias-label-tertiary);font-size:11px;overflow-wrap:anywhere}',
      '.dsjg_switch{appearance:none;position:relative;flex:none;width:34px;height:19px;border-radius:999px;border:0;padding:0;background:var(--dsw-alias-border-l2);cursor:pointer;transition:background .15s ease}',
      '.dsjg_switch[data-on=true]{background:var(--dsw-alias-brand-primary)}',
      '.dsjg_switch:disabled{opacity:.55;cursor:default}',
      '.dsjg_knob{position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease}',
      '.dsjg_switch[data-on=true] .dsjg_knob{transform:translateX(15px)}',
      '.dsjg_actions{display:flex;gap:6px;flex-wrap:wrap}',
      '.dsjg_btn{appearance:none;font:inherit;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);padding:4px 9px;cursor:pointer;display:inline-flex;align-items:center;gap:5px}',
      '.dsjg_btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsjg_btn:disabled{opacity:.5;cursor:default}',
      '.dsjg_btn[data-danger=true]{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent)}',
      '.dsjg_btn[data-primary=true]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent)}',
      '.dsjg_spin{display:inline-block;width:10px;height:10px;border-radius:50%;border:1.5px solid currentColor;border-right-color:transparent;animation:dsjg-spin .7s linear infinite}',
      '@keyframes dsjg-spin{to{transform:rotate(360deg)}}',
      '.dsjg_note{font-size:11px;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-layer-2);border-radius:7px;padding:5px 8px;overflow-wrap:anywhere}',
      '.dsjg_note[data-tone=bad]{color:var(--dsw-alias-state-error-primary)}',
      '.dsjg_note[data-tone=good]{color:var(--dsw-alias-state-success-primary)}',
      '.dsjg_live{display:flex;flex-direction:column;gap:6px}',
      '.dsjg_live:empty{display:none}',
      '.dsjg_sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
      '.dsjg_sectionHead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:1px}',
      '.dsjg_sectionTitle{font-size:11px;color:var(--dsw-alias-label-tertiary);font-weight:550;letter-spacing:.02em}',
      '.dsjg_time{font-size:10px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dsjg_stats{display:flex;gap:5px;flex-wrap:wrap}',
      '.dsjg_stat{display:inline-flex;align-items:center;gap:3px;border-radius:999px;padding:1px 7px;font-size:10px;line-height:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.dsjg_stat b{font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.dsjg_stat[data-tone=ok] b{color:var(--dsw-alias-state-success-primary)}',
      '.dsjg_stat[data-tone=bad] b{color:var(--dsw-alias-state-error-primary)}',
      '.dsjg_stat[data-tone=warn] b{color:var(--dsw-alias-state-warn-primary)}',
      '.dsjg_list{display:flex;flex-direction:column;gap:5px;max-height:min(38vh,300px);overflow-y:auto;overscroll-behavior:contain;padding-right:2px}',
      '.dsjg_list::-webkit-scrollbar{width:5px}.dsjg_list::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:999px}',
      '.dsjg_empty{border:.5px dashed var(--dsw-alias-border-l2);border-radius:9px;padding:10px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px}',
      '.dsjg_file{border:.5px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:7px 8px;display:flex;flex-direction:column;gap:4px}',
      '.dsjg_fileHead{display:flex;align-items:center;gap:6px;min-width:0}',
      '.dsjg_status{flex:none;border-radius:999px;padding:0 6px;font-size:10px;line-height:16px;font-weight:600;letter-spacing:.02em}',
      '.dsjg_status[data-status=pass]{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent)}',
      '.dsjg_status[data-status=cleaned]{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 13%,transparent)}',
      '.dsjg_status[data-status=needs_review]{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 13%,transparent)}',
      '.dsjg_status[data-status=needs_clean],.dsjg_status[data-status=unverified],.dsjg_status[data-status=restored]{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 13%,transparent)}',
      '.dsjg_status[data-status=skipped]{color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-layer-2)}',
      '.dsjg_fileName{color:var(--dsw-alias-label-primary);font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}',
      '.dsjg_format{flex:none;font-size:10px;color:var(--dsw-alias-label-tertiary)}',
      '.dsjg_finding{display:flex;gap:5px;font-size:11px;line-height:17px;overflow-wrap:anywhere}',
      '.dsjg_dot{flex:none;width:5px;height:5px;border-radius:50%;margin-top:6px;background:var(--dsw-alias-label-tertiary)}',
      '.dsjg_finding[data-severity=blocker] .dsjg_dot{background:var(--dsw-alias-state-error-primary)}',
      '.dsjg_finding[data-severity=warning] .dsjg_dot{background:var(--dsw-alias-state-warn-primary)}',
      '.dsjg_finding[data-severity=removed] .dsjg_dot{background:var(--dsw-alias-state-success-primary)}',
      '.dsjg_findingText{flex:1;min-width:0;color:var(--dsw-alias-label-secondary)}',
      '.dsjg_finding[data-severity=blocker] .dsjg_findingText{color:var(--dsw-alias-label-primary)}',
      '.dsjg_before{color:var(--dsw-alias-label-tertiary);font-size:10px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsjg_moreLink{appearance:none;font:inherit;font-size:10px;line-height:16px;border:0;background:0 0;padding:0;color:var(--dsw-alias-label-tertiary);cursor:pointer;text-align:left;align-self:flex-start}',
      '.dsjg_moreLink:hover{color:var(--dsw-alias-label-secondary);text-decoration:underline}',
      '.dsjg_removed{display:flex;flex-direction:column;gap:3px;border-top:.5px dashed var(--dsw-alias-border-l1);padding-top:4px;max-height:120px;overflow-y:auto}',
      '.dsjg_foot{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:.5px solid var(--dsw-alias-border-l1);padding-top:7px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px}',
      '.dsjg_foot span:last-child{white-space:nowrap;opacity:.8}',
      '@media (prefers-reduced-motion: reduce){.dsjg_panel{animation:none}.dsjg_host,.dsjg_switch,.dsjg_knob{transition:none}.dsjg_spin{animation-duration:1.6s}}',
      '@media (forced-colors: active){.dsjg_host,.dsjg_panel,.dsjg_btn,.dsjg_switch,.dsjg_file{border:1px solid ButtonText}.dsjg_switch[data-on=true]{background:Highlight}}',
    ].join('')

    const zh = {
      'bar.label': '净稿',
      'bar.on': '开',
      'bar.off': '关',
      'bar.tipOn': '净稿已开启：点击关闭。生成的文件会自动去掉过程话术；未完成项会在交付前被拦下。',
      'bar.tipOff': '净稿已关闭：点击开启对外定稿模式。',
      'bar.loading': '读取中',
      'bar.error': '重试',
      'bar.tipLoading': '正在读取净稿状态…',
      'bar.tipError': '净稿状态未连接：点击重试。',
      'bar.more': '查看净稿审查',
      'bar.issues': '{n} 项待处理',
      'panel.title': '净稿',
      'panel.subtitle': '把过程留在工作区，只把成稿交出去。',
      'panel.close': '关闭',
      'panel.master': '对外定稿',
      'panel.masterDescOn': '自动去除 Markdown、Word、Excel、PPT、HTML、PDF 中的过程话术、操作提示与 AI 痕迹。',
      'panel.masterDescOff': '当前不介入输出；文件按原样生成。打开后立即生效，无需重启。',
      'panel.strict': '严格交付闸门',
      'panel.strictDescOn': '批注、修订、演讲者备注、隐藏工作表也会阻断交付。',
      'panel.strictDescOff': '批注/修订/备注/隐藏表只警告；占位符与 PDF 正文残留仍会阻断。',
      'panel.strictDescMasterOff': '总开关开启后才生效；当前不会阻断任何交付。',
      'panel.auditOn': '扫描并清理最近的文档',
      'panel.auditOff': '只读检查最近的文档',
      'panel.auditing': '正在检查…',
      'panel.restore': '恢复上次清理',
      'panel.restoreNamed': '恢复上次清理：{name}',
      'panel.confirmRestore': '确认恢复 {name}？',
      'panel.restoreMeta': '将覆盖 {path}，备份于 {time}',
      'panel.restoreTimeout': '恢复确认已超时，未改动文件。',
      'panel.confirmRestoreStatus': '恢复将覆盖 {name}。请再点一次确认。',
      'panel.offline': '与宿主的连接中断，以下为上次读取的状态；正在自动重试。',
      'panel.noBackups': '还没有可恢复的备份',
      'panel.latest': '最近一次审查',
      'panel.empty': '还没有审查记录。开启后写入或交付文档时，结果会出现在这里。',
      'panel.local': '本地处理 · 不联网 · 改写前自动备份',
      'panel.sources.present': '交付前复检',
      'panel.sources.tool': '工具复检',
      'panel.sources.auto': '写入后自动清理',
      'panel.sources.auto-shell': '生成文档后自动清理',
      'panel.sources.scan': '复检最近文档',
      'panel.sources.check': '只读检查',
      'panel.sources.restore': '已从备份恢复',
      'status.pass': '通过',
      'status.cleaned': '已清理',
      'status.needs_review': '需处理',
      'status.needs_clean': '待清理',
      'status.unverified': '未验证',
      'status.skipped': '跳过',
      'status.restored': '已恢复',
      'summary.cleaned': '已清理',
      'summary.passed': '通过',
      'summary.pending': '待处理',
      'summary.unverified': '未验证',
      'file.showRemoved': '查看已去掉的 {n} 项',
      'file.hideRemoved': '收起已去掉的 {n} 项',
      'file.showCleanable': '查看可清理的 {n} 项',
      'file.hideCleanable': '收起可清理的 {n} 项',
      'file.clear': '本次没有需要清理的内容。',
      'file.removedOnly': '已自动去掉 {n} 项。',
      'file.cleanableOnly': '可清理 {n} 项（尚未写回）。',
      'file.warnOnly': '{n} 项提醒，请人工留意。',
      'note.enabledOn': '已开启：之后的输出按对外定稿处理。',
      'note.enabledOff': '已关闭：之后的文件不再自动清理。',
      'note.strictOn': '严格交付闸门已开启。',
      'note.strictOff': '严格闸门已关闭：内部痕迹只警告、不阻断。',
      'note.scanEmpty': '当前工作目录没有找到支持的文档。',
      'note.scanReadOnly': '只读检查了最近 {n} 份文档，未改动文件。',
      'note.scannedCleaned': '检查了最近 {n} 份文档，已清理并写回 {m} 份（原文件已备份）。',
      'note.scannedNoChange': '检查了最近 {n} 份文档，本次没有需要写回的清理。',
      'note.restored': '已恢复：{name}',
      'note.loadError': '读取净稿状态失败：{error}',
    }

    const en = {
      'bar.label': 'Clean copy',
      'bar.on': 'On',
      'bar.off': 'Off',
      'bar.tipOn': 'Clean copy is on: click to turn off. Output files are cleaned automatically and unfinished items block delivery.',
      'bar.tipOff': 'Clean copy is off: click to turn on final-deliverable mode.',
      'bar.loading': 'Loading',
      'bar.error': 'Retry',
      'bar.tipLoading': 'Loading Clean copy state…',
      'bar.tipError': 'Clean copy state is unavailable: click to retry.',
      'bar.more': 'Open clean-copy review',
      'bar.issues': '{n} need attention',
      'panel.title': 'Clean copy',
      'panel.subtitle': 'Keep the process in the workspace; ship only the finished document.',
      'panel.close': 'Close',
      'panel.master': 'External-ready output',
      'panel.masterDescOn': 'Removes process talk, file-operation notes, and AI traces from Markdown, Word, Excel, PowerPoint, HTML, and PDF.',
      'panel.masterDescOff': 'Inactive. Files are written as usual. Turn it on to apply immediately; no restart needed.',
      'panel.strict': 'Strict delivery gate',
      'panel.strictDescOn': 'Comments, tracked changes, speaker notes, and hidden worksheets also block delivery.',
      'panel.strictDescOff': 'Comments, changes, notes, and hidden sheets only warn; placeholders and PDF residue still block.',
      'panel.strictDescMasterOff': 'Has no effect until the master switch is on; nothing blocks delivery now.',
      'panel.auditOn': 'Scan and clean recent documents',
      'panel.auditOff': 'Read-only check of recent documents',
      'panel.auditing': 'Rechecking…',
      'panel.restore': 'Restore last cleanup',
      'panel.restoreNamed': 'Restore last cleanup: {name}',
      'panel.confirmRestore': 'Confirm restore of {name}?',
      'panel.restoreMeta': 'Overwrites {path}; backed up at {time}',
      'panel.restoreTimeout': 'Restore confirmation timed out; nothing changed.',
      'panel.confirmRestoreStatus': 'Restoring will overwrite {name}. Click again to confirm.',
      'panel.offline': 'Lost connection to the host. Showing the last loaded state; retrying automatically.',
      'panel.noBackups': 'No backup to restore yet',
      'panel.latest': 'Latest review',
      'panel.empty': 'No reviews yet. Turn it on; results appear here after a document is written or delivered.',
      'panel.local': 'Local only · No network · Backs up before rewriting',
      'panel.sources.present': 'Pre-delivery recheck',
      'panel.sources.tool': 'Tool recheck',
      'panel.sources.auto': 'Cleaned after write',
      'panel.sources.auto-shell': 'Cleaned after generation',
      'panel.sources.scan': 'Recent-document recheck',
      'panel.sources.check': 'Read-only check',
      'panel.sources.restore': 'Restored from backup',
      'status.pass': 'Pass',
      'status.cleaned': 'Cleaned',
      'status.needs_review': 'Needs work',
      'status.needs_clean': 'Needs clean',
      'status.unverified': 'Unverified',
      'status.skipped': 'Skipped',
      'status.restored': 'Restored',
      'summary.cleaned': 'Cleaned',
      'summary.passed': 'Passed',
      'summary.pending': 'Pending',
      'summary.unverified': 'Unverified',
      'file.showRemoved': 'Show {n} removed items',
      'file.hideRemoved': 'Hide {n} removed items',
      'file.showCleanable': 'Show {n} cleanable items',
      'file.hideCleanable': 'Hide {n} cleanable items',
      'file.clear': 'Nothing needed cleaning.',
      'file.removedOnly': '{n} item(s) removed automatically.',
      'file.cleanableOnly': '{n} item(s) can be cleaned (not written yet).',
      'file.warnOnly': '{n} warning(s) to review.',
      'note.enabledOn': 'On: output is now treated as external-ready final copy.',
      'note.enabledOff': 'Off: files will no longer be cleaned automatically.',
      'note.strictOn': 'Strict delivery gate is on.',
      'note.strictOff': 'Strict gate is off: internal traces warn but do not block.',
      'note.scanEmpty': 'No supported documents found in the working directory.',
      'note.scanReadOnly': 'Read-only check finished for the latest {n} document(s); nothing was changed.',
      'note.scannedCleaned': 'Checked the latest {n} document(s); cleaned and rewrote {m} (originals backed up).',
      'note.scannedNoChange': 'Checked the latest {n} document(s); nothing needed to be rewritten.',
      'note.restored': 'Restored: {name}',
      'note.loadError': 'Could not load clean-copy state: {error}',
    }

    function installStyles() {
      if (typeof document === 'undefined') return
      if (document.querySelector(`style[data-plugin-css=${JSON.stringify(CSS_TAG_ID)}]`) !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = NS
      tag.dataset.pluginCss = CSS_TAG_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    async function requestJson(path, method, payload) {
      const init = { method, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: {} }
      if (payload !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(payload)
      }
      const response = await fetch(path, init)
      const body = await response.json().catch(() => ({}))
      if (!response.ok || body.ok === false) throw new Error(body.error ?? `HTTP ${response.status}`)
      return body
    }

    function Glyph() {
      return h('svg', { className: 'dsjg_glyph', width: 14, height: 14, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M9.5 4.8h11.2l6 6v20.4h-17.2z', stroke: 'currentColor', strokeWidth: 2.2, strokeLinejoin: 'round' }),
        h('path', { d: 'M20.7 4.8v6.2h6', stroke: 'currentColor', strokeWidth: 2.2, strokeLinejoin: 'round' }),
        h('path', { d: 'M13.5 15h8.5M13.5 19.5h6', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round' }),
        h('path', { d: 'M13.2 25.1l2.6 2.6 6.9-7', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Switch(props) {
      const { checked, disabled, label, onChange } = props
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'dsjg_switch',
        'aria-checked': checked === true,
        'aria-label': label,
        'data-on': checked === true,
        disabled: disabled === true,
        onClick: () => { if (disabled !== true) onChange(checked !== true) },
      }, h('span', { className: 'dsjg_knob', 'aria-hidden': true }))
    }

    function formatTime(at) {
      try {
        return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      } catch {
        return ''
      }
    }

    function shortText(value, max) {
      const text = String(value ?? '').replace(/\s+/g, ' ').trim()
      return text.length > max ? `${text.slice(0, max - 1)}…` : text
    }

    function FileRow(props) {
      const { file, t, expanded, onToggle } = props
      const findings = Array.isArray(file.findings) ? file.findings : []
      const blockers = findings.filter((f) => f.severity === 'blocker')
      const warnings = findings.filter((f) => f.severity === 'warning')
      const removed = findings.filter((f) => f.severity === 'removed')
      const key = `${file.path}:${file.status}`
      const isOpen = expanded[key] === true
      const statusLabel = t(`status.${file.status}`)
      const visible = [...blockers, ...warnings]
      const applied = file.applied === true && file.status === 'cleaned'
      const removedSummary = applied
        ? t('file.removedOnly', { n: removed.length })
        : t('file.cleanableOnly', { n: removed.length })
      const removedToggle = applied
        ? t(isOpen ? 'file.hideRemoved' : 'file.showRemoved', { n: removed.length })
        : t(isOpen ? 'file.hideCleanable' : 'file.showCleanable', { n: removed.length })
      return h('div', { className: 'dsjg_file' },
        h('div', { className: 'dsjg_fileHead', title: file.path },
          h('span', { className: 'dsjg_status', 'data-status': file.status }, statusLabel),
          h('span', { className: 'dsjg_fileName' }, file.name),
          h('span', { className: 'dsjg_format' }, file.format)),
        visible.map((finding, index) => h('div', {
          key: `f-${index}`,
          className: 'dsjg_finding',
          'data-severity': finding.severity,
        },
        h('span', { className: 'dsjg_dot', 'aria-hidden': true }),
        h('span', { className: 'dsjg_findingText' },
          finding.message,
          finding.before !== undefined && finding.before !== ''
            ? h('span', { className: 'dsjg_before', title: finding.before }, `“${shortText(finding.before, 90)}”`)
            : null))),
        visible.length === 0 && removed.length === 0
          ? h('div', { className: 'dsjg_findingText', style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, t('file.clear'))
          : null,
        visible.length === 0 && removed.length > 0
          ? h('div', { className: 'dsjg_findingText', style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, removedSummary)
          : null,
        visible.length > 0 && removed.length > 0
          ? h('div', { className: 'dsjg_findingText', style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, removedSummary)
          : null,
        removed.length > 0
          ? h('button', { type: 'button', className: 'dsjg_moreLink', 'aria-expanded': isOpen, onClick: () => onToggle(key) },
            removedToggle)
          : null,
        isOpen
          ? h('div', { className: 'dsjg_removed' }, removed.map((finding, index) => h('div', {
            key: `r-${index}`,
            className: 'dsjg_finding',
            'data-severity': applied ? 'removed' : 'warning',
          },
          h('span', { className: 'dsjg_dot', 'aria-hidden': true }),
          h('span', { className: 'dsjg_findingText' },
            finding.message,
            finding.before ? h('span', { className: 'dsjg_before', title: finding.before }, `“${shortText(finding.before, 80)}”`) : null))))
          : null)
    }

    function ReviewPanel(props) {
      const { t, snapshot, style, panelRef, closeButtonRef, busy, scanning, note, scanningNote, onClose, onPatch, onAudit, onRestore, restoreArmed, expanded, onToggleExpanded } = props
      const state = snapshot.state ?? {}
      const enabled = state.enabled === true
      const strictOn = state.strictDelivery !== false
      const backup = state.backup ?? null
      const recent = Array.isArray(snapshot.recent) ? snapshot.recent : []
      const latest = recent[0]
      const summary = latest?.summary ?? {}
      const files = Array.isArray(latest?.files) ? latest.files : []
      const pending = Number(summary.needsReview ?? 0) + Number(summary.needsClean ?? 0)
      const strictDesc = !enabled
        ? t('panel.strictDescMasterOff')
        : (strictOn ? t('panel.strictDescOn') : t('panel.strictDescOff'))
      const restoreLabel = backup === null
        ? t('panel.restore')
        : t(restoreArmed ? 'panel.confirmRestore' : 'panel.restoreNamed', { name: backup.name })
      const restoreTitle = backup === null
        ? t('panel.noBackups')
        : `${t('panel.restoreMeta', { path: backup.path, time: formatTime(backup.at) })}`
      return h('div', {
        className: 'dsjg_panel',
        ref: panelRef,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('panel.title'),
        tabIndex: -1,
        style,
      },
      h('div', { className: 'dsjg_head' },
        h('div', { className: 'dsjg_titleWrap' },
          h(Glyph),
          h('span', { className: 'dsjg_title' }, t('panel.title')),
          h('span', { className: 'dsjg_ver' }, `v${PLUGIN_VERSION}`)),
        h('button', { type: 'button', className: 'dsjg_x', ref: closeButtonRef, 'aria-label': t('panel.close'), title: t('panel.close'), onClick: onClose }, '×')),
      h('div', { className: 'dsjg_lede' }, t('panel.subtitle')),
      snapshot.status === 'error'
        ? h('div', { className: 'dsjg_note', 'data-tone': 'bad' }, t('panel.offline'))
        : null,
      h('div', { className: 'dsjg_card' },
        h('div', { className: 'dsjg_switchRow' },
          h('div', { className: 'dsjg_switchText' },
            h('span', { className: 'dsjg_switchName' }, t('panel.master')),
            h('span', { className: 'dsjg_switchDesc' }, t(enabled ? 'panel.masterDescOn' : 'panel.masterDescOff'))),
          h(Switch, { checked: enabled, disabled: busy || snapshot.status !== 'ready', label: t('panel.master'), onChange: (next) => onPatch({ enabled: next }) })),
        h('div', { className: 'dsjg_switchRow' },
          h('div', { className: 'dsjg_switchText' },
            h('span', { className: 'dsjg_switchName' }, t('panel.strict')),
            h('span', { className: 'dsjg_switchDesc' }, strictDesc)),
          h(Switch, { checked: strictOn, disabled: busy || snapshot.status !== 'ready', label: t('panel.strict'), onChange: (next) => onPatch({ strictDelivery: next }) }))),
      h('div', { className: 'dsjg_actions' },
        h('button', { type: 'button', className: 'dsjg_btn', 'data-primary': true, disabled: scanning || snapshot.status !== 'ready', onClick: onAudit },
          scanning ? h('span', { className: 'dsjg_spin', 'aria-hidden': true }) : null,
          scanning ? t('panel.auditing') : t(enabled ? 'panel.auditOn' : 'panel.auditOff')),
        h('button', {
          type: 'button',
          className: 'dsjg_btn',
          'data-danger': restoreArmed,
          disabled: busy || snapshot.status !== 'ready' || Number(state.backupCount ?? 0) === 0,
          title: restoreTitle,
          onClick: onRestore,
        }, restoreLabel)),
      h('div', { className: 'dsjg_live', 'aria-live': 'polite', role: 'status' },
        scanningNote !== null
          ? h('div', { className: 'dsjg_note', 'data-tone': scanningNote.tone }, scanningNote.text)
          : null,
        note !== null
          ? h('div', { className: 'dsjg_note', 'data-tone': note.tone }, note.text)
          : null,
        restoreArmed && backup !== null
          ? h('span', { className: 'dsjg_sr' }, t('panel.confirmRestoreStatus', { name: backup.name }))
          : null),
      h('div', { className: 'dsjg_sectionHead' },
        h('span', { className: 'dsjg_sectionTitle' }, latest ? `${t('panel.latest')} · ${t(`panel.sources.${latest.source}`)}` : t('panel.latest')),
        latest ? h('span', { className: 'dsjg_time' }, formatTime(latest.at)) : null),
      latest === undefined
        ? h('div', { className: 'dsjg_empty' }, t('panel.empty'))
        : h(React.Fragment, null,
          h('div', { className: 'dsjg_stats' },
            Number(summary.cleaned ?? 0) > 0 ? h('span', { className: 'dsjg_stat', 'data-tone': 'ok' }, t('summary.cleaned'), ' ', h('b', null, summary.cleaned)) : null,
            Number(summary.passed ?? 0) > 0 ? h('span', { className: 'dsjg_stat', 'data-tone': 'ok' }, t('summary.passed'), ' ', h('b', null, summary.passed)) : null,
            pending > 0 ? h('span', { className: 'dsjg_stat', 'data-tone': 'bad' }, t('summary.pending'), ' ', h('b', null, pending)) : null,
            Number(summary.unverified ?? 0) > 0 ? h('span', { className: 'dsjg_stat', 'data-tone': 'warn' }, t('summary.unverified'), ' ', h('b', null, summary.unverified)) : null),
          files.length === 0
            ? h('div', { className: 'dsjg_empty' }, t('panel.empty'))
            : h('div', { className: 'dsjg_list' }, files.map((file) => h(FileRow, {
              key: `${latest.id}:${file.path}`,
              file,
              t,
              expanded,
              onToggle: onToggleExpanded,
            })))),
      h('div', { className: 'dsjg_foot' },
        h('span', null, t('panel.local')),
        h('span', null, enabled ? t('bar.on') : t('bar.off'))))
    }

    function JingGaoControl(props) {
      const { t } = props
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const [snapshot, setSnapshot] = React.useState({ status: 'loading', state: { enabled: false, strictDelivery: true, backupCount: 0 }, recent: [] })
      const [open, setOpen] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [scanning, setScanning] = React.useState(false)
      const [note, setNote] = React.useState(null)
      const [scanningNote, setScanningNote] = React.useState(null)
      const [restoreArmed, setRestoreArmed] = React.useState(false)
      const [expanded, setExpanded] = React.useState({})
      const [pos, setPos] = React.useState({ left: 12, bottom: 80, width: 390 })
      const hostRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const moreRef = React.useRef(null)
      const closeButtonRef = React.useRef(null)
      const aliveRef = React.useRef(true)
      const armedTimer = React.useRef(0)

      const applyBody = React.useCallback((body, recentFallback) => {
        setSnapshot((prev) => ({
          status: 'ready',
          state: { ...prev.state, ...(body.state ?? {}) },
          recent: Array.isArray(body.recent) ? body.recent : (recentFallback ?? prev.recent),
        }))
      }, [])

      const load = React.useCallback(async (silent) => {
        try {
          const body = await requestJson(`${API.state}?session=${encodeURIComponent(sessionId)}`, 'GET')
          if (aliveRef.current) applyBody(body)
        } catch {
          if (!aliveRef.current) return
          setSnapshot((prev) => ({ ...prev, status: 'error' }))
        }
      }, [sessionId, applyBody])

      React.useEffect(() => {
        aliveRef.current = true
        let timer = 0
        let stopped = false
        const tick = async () => {
          await load(true)
          if (!stopped) timer = setTimeout(tick, POLL_MS)
        }
        void tick()
        return () => {
          stopped = true
          aliveRef.current = false
          clearTimeout(timer)
          clearTimeout(armedTimer.current)
        }
      }, [load])

      const patch = React.useCallback(async (patchValue) => {
        const previous = snapshot
        setBusy(true)
        setNote(null)
        setSnapshot((prev) => ({ ...prev, state: { ...prev.state, ...patchValue } }))
        try {
          const body = await requestJson(API.state, 'POST', { ...patchValue, sessionId })
          applyBody(body)
          if (typeof patchValue.enabled === 'boolean') {
            setNote({ tone: 'good', text: t(patchValue.enabled ? 'note.enabledOn' : 'note.enabledOff') })
          } else if (typeof patchValue.strictDelivery === 'boolean') {
            setNote({ tone: 'good', text: t(patchValue.strictDelivery ? 'note.strictOn' : 'note.strictOff') })
          }
        } catch (error) {
          setSnapshot(previous)
          setNote({ tone: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy(false)
        }
      }, [applyBody, sessionId, snapshot, t])

      const audit = React.useCallback(async () => {
        if (scanning) return
        setScanning(true)
        setScanningNote(null)
        setNote(null)
        try {
          const body = await requestJson(API.audit, 'POST', { sessionId })
          applyBody(body)
          if (Number(body.scanned ?? 0) === 0) setScanningNote({ tone: 'normal', text: t('note.scanEmpty') })
          else if (body.mode === 'check') setScanningNote({ tone: 'normal', text: t('note.scanReadOnly', { n: body.scanned }) })
          else {
            const cleaned = Number(body.result?.summary?.cleaned ?? 0)
            setScanningNote({
              tone: 'good',
              text: t(cleaned > 0 ? 'note.scannedCleaned' : 'note.scannedNoChange', { n: body.scanned, m: cleaned }),
            })
          }
        } catch (error) {
          setScanningNote({ tone: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setScanning(false)
        }
      }, [applyBody, scanning, sessionId, t])

      const restore = React.useCallback(async () => {
        if (!restoreArmed) {
          setRestoreArmed(true)
          clearTimeout(armedTimer.current)
          armedTimer.current = setTimeout(() => {
            setRestoreArmed(false)
            setNote({ tone: 'normal', text: t('panel.restoreTimeout') })
          }, 4500)
          return
        }
        clearTimeout(armedTimer.current)
        setRestoreArmed(false)
        setBusy(true)
        setNote(null)
        try {
          const body = await requestJson(API.restore, 'POST', { sessionId })
          applyBody(body)
          const name = body.restored?.name || String(body.restored?.path ?? '').split(/[\\/]/).pop() || ''
          setNote({ tone: 'good', text: t('note.restored', { name }) })
        } catch (error) {
          setNote({ tone: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy(false)
        }
      }, [applyBody, restoreArmed, sessionId, t])

      const closePanel = React.useCallback((returnFocus) => {
        setOpen(false)
        setRestoreArmed(false)
        if (returnFocus === true) window.setTimeout(() => moreRef.current?.focus(), 0)
      }, [])

      const togglePanel = React.useCallback(() => {
        if (open) {
          closePanel(false)
          return
        }
        const rect = hostRef.current?.getBoundingClientRect()
        if (rect !== undefined) {
          const width = Math.min(392, Math.max(280, window.innerWidth - 24))
          const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
          const bottom = Math.max(12, window.innerHeight - rect.top + 8)
          setPos({ left, bottom, width })
        }
        setNote(null)
        setScanningNote(null)
        setOpen(true)
      }, [open, closePanel])

      React.useEffect(() => {
        if (!open) return undefined
        const timer = window.setTimeout(() => closeButtonRef.current?.focus(), 0)
        return () => window.clearTimeout(timer)
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onDown = (event) => {
          if (panelRef.current?.contains(event.target) === true) return
          if (hostRef.current?.contains(event.target) === true) return
          closePanel(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closePanel(true)
            return
          }
          if (event.key === 'Tab') {
            const root = panelRef.current
            if (root === null) return
            const nodes = [...root.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
              .filter((node) => node.getClientRects().length > 0)
            if (nodes.length === 0) {
              event.preventDefault()
              root.focus()
              return
            }
            const first = nodes[0]
            const last = nodes[nodes.length - 1]
            const active = document.activeElement
            if (event.shiftKey && (active === first || !root.contains(active))) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && (active === last || !root.contains(active))) {
              event.preventDefault()
              first.focus()
            }
          }
        }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open, closePanel])

      const state = snapshot.state ?? {}
      const connection = snapshot.status === 'ready' ? 'ready' : (snapshot.status === 'error' ? 'error' : 'loading')
      const enabled = connection === 'ready' && state.enabled === true
      const latest = Array.isArray(snapshot.recent) ? snapshot.recent[0] : undefined
      const blockerCount = connection !== 'ready' || latest === undefined ? 0 : (latest.files ?? []).reduce((sum, file) => sum + (file.findings ?? []).filter((f) => f.severity === 'blocker').length, 0)
      const stateLabel = connection === 'loading' ? t('bar.loading') : (connection === 'error' ? t('bar.error') : t(enabled ? 'bar.on' : 'bar.off'))
      const toggleTitle = connection === 'loading' ? t('bar.tipLoading') : (connection === 'error' ? t('bar.tipError') : t(enabled ? 'bar.tipOn' : 'bar.tipOff'))
      const togglePressed = connection === 'ready' ? enabled : undefined

      return h(React.Fragment, null,
        h('span', { className: 'dsjg_host', ref: hostRef, 'data-on': enabled },
          h('button', {
            type: 'button',
            className: 'dsjg_toggle',
            title: toggleTitle,
            'aria-pressed': togglePressed,
            disabled: busy || connection === 'loading',
            onClick: () => {
              if (connection === 'error') {
                void load(false)
                return
              }
              if (connection === 'ready') void patch({ enabled: !enabled })
            },
          },
          h(Glyph),
          h('span', { className: 'dsjg_label' }, t('bar.label')),
          h('span', { className: 'dsjg_state' }, stateLabel)),
          h('button', {
            type: 'button',
            className: 'dsjg_more',
            ref: moreRef,
            title: t('bar.more'),
            'aria-label': t('bar.more'),
            'aria-expanded': open,
            onClick: togglePanel,
          },
          blockerCount > 0
            ? h('span', { className: 'dsjg_badge', title: t('bar.issues', { n: blockerCount }) }, blockerCount > 99 ? '99+' : String(blockerCount))
            : h('span', { className: 'dsjg_caret', 'aria-hidden': true }, '▾'))),
        open
          ? ReactDOM.createPortal(h(ReviewPanel, {
            t,
            snapshot,
            style: { left: `${pos.left}px`, bottom: `${pos.bottom}px`, width: `${pos.width}px` },
            panelRef,
            closeButtonRef,
            busy,
            scanning,
            note,
            scanningNote,
            onClose: () => closePanel(true),
            onPatch: (value) => { void patch(value) },
            onAudit: () => { void audit() },
            onRestore: () => { void restore() },
            restoreArmed,
            expanded,
            onToggleExpanded: (key) => setExpanded((prev) => ({ ...prev, [key]: prev[key] !== true })),
          }), document.body)
          : null)
    }

    const inject = ['slots', 'locale']
    function apply(ctx) {
      installStyles()
      const disposers = [
        ctx.locale.register(NS, { zh, en }),
        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          id: ENTRY_ID,
          order: 42,
          inject: () => ({ t: (key, params) => ctx.locale.bind(NS)(key, params) }),
        }, JingGaoControl)),
      ]
      ctx.effect(() => () => {
        for (const dispose of disposers.splice(0)) {
          try {
            dispose()
          } catch {
            // 已随 fiber 卸载。
          }
        }
      }, `${NS}: ui mounts`)
    }
    return { apply, inject }
  },
})
