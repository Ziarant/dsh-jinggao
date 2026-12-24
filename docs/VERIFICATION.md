# 验证记录

验证时间：2026-12-20（Asia/Shanghai）
环境：Windows · DeepSeek Harness `0.3.0-rc.2`（Desktop profile）· Node `v22.16.0` · 插件 `dsh-jinggao@0.1.1`（第 1–6 节为 v0.1.0 初始验证记录；第 7 节为 2026-12-24 的 v0.1.1 修订验证）

## 1. 自动化检查

| 命令 | 结果 |
| --- | --- |
| `npm run check` | 通过：运行时 JS 语法、manifest、zh/en locale、图标 36×36 SVG 约束 |
| `npm test` | **11/11 通过**：10 个引擎测试 + 1 个宿主集成测试 |
| `npm pack`（真实产物 `dsh-jinggao-0.1.0.tgz`） | 30 个文件（约 160 KB）；在独立临时目录解包后 `npm run check` 通过，`npm test` 11/11 通过；清单不含 `.tmp`、测试备份、密钥或 `node_modules` |

引擎测试覆盖：

- 句子规划：删除过程话术，保留数据、来源、合规提示与正当的 AI 主题事实句；占位符判定不把说明文里引用的词当缺口。
- Markdown：front matter 元字段、内部注释、过程小节、空壳标题、AI 声明、操作指引；保留行内代码/围栏代码、数据来源与占位符 blocker。
- HTML：generator meta、注释、整块过程说明、空壳标题；保留 `pre/code/script`；占位符 blocker。
- DOCX：带样式跨 run 清理、空壳标题、占位符 blocker、作者/说明/应用/模板/缩略图清理、原文件备份字节一致。
- PPTX：幻灯片文字与元数据清理、ZIP 可重读、演讲者备注与占位符 blocker。
- XLSX：inlineStr 与 sharedStrings 两条路径、带命名空间的核心属性、隐藏工作表 blocker、`strict=false` 仅警告。
- PDF：真实文本/Info 元数据的只读审查；PDF 字节不被修改；干净 PDF 通过；无文字层 PDF 标 `unverified`。
- 批次/目录：不支持格式跳过、缺失文件阻断、递归收集忽略 `node_modules` 和隐藏目录。

宿主集成测试（真实 `apply(ctx)` + 内存 Cordis 路由/工具注册表）覆盖：初始提示词为空、默认关闭、`GET/POST /state`、跨源拒绝、开启后提示词注入、write 后自动清理与备份、`present` 放行、占位符 `present` 拒绝、`jinggao_finalize mode=check` 严格 JSON、`/audit` 路由、`/restore` 与恢复报告、关闭后提示词/闸门/自动清理停用、关闭时 `/audit` 只读。

## 2. 安装与注册

- `plugin_manager install_bundle(target = D:\Harness\music\plugins\dsh-jinggao)` 返回 `application: "applied"`，`enabled: true`，`warnings: []`。
- `plugin_manager list_bundles` 显示：`name: dsh-jinggao`，`version: 0.1.0`，`source: link:D:\Harness\music\plugins\dsh-jinggao`，`enabled: true`，`installed: true`，行 `rowId: jinggao / entryId: include:jinggao`，描述为“净稿 · 对外定稿…”。
- `plugin_manager list_plugins` 显示 `entryId: include:jinggao`，`moduleName: dsh-jinggao`，`enabled: true`，`fiberPhase: active`。
- `cordis_inspect` Client `Slots.listSubTree(root = "conversation.input.left")` 显示 `selected.occupants` 包含 `id: "jinggao", order: 42, active: true`，与宿主内置控件和现有插件并排，不替换内置项。
- 由于桌面会话被锁，无法操作真实浏览器完成“点击开关”的截图验证；也未断言像素级布局/主题对比/读屏表现。Client slot 已注册且 `client.js` 通过 `node --check`，但这不等于视觉验证完成。
- 本机直接不带登录 Cookie 访问 `http://127.0.0.1:7184/api/dsh-jinggao/state` 返回 401；没有绕过认证，也未读取浏览器资料。HTTP 路由行为由上述宿主集成测试覆盖。

## 3. 本机真实运行验证

以下操作在本机安装后的插件实例上完成（后已清理测试文件与测试备份，并将状态重置为“开启、严格、无测试记录”）：

### 3.1 开关与提示词

- 开启后，当前会话的系统提示注入中实际出现了“净稿 · 对外定稿模式（已开启）”，并包含六类格式、禁用过程话术、保留事实/来源/合规提示、`jinggao_finalize` 与 `present` 流程。
- 暂停插件再启用后提示词消失/恢复，`jinggao_status` 返回 `enabled: true, strictDelivery: true`。
- 测试结束清理后再次检查：`enabled: true, strictDelivery: true, backupCount: 0, recent: []`。

### 3.2 写入后自动清理 + `present` 拦截 + 恢复

- 用 `write` 写入一份故意含过程小节的 `.tmp/live-demo.md`。文件保持 `needs_review`（仍含单独一项 `待补充`），但其中 5 项过程话术/小节已被自动去掉：请求状语、目的说明、“使用说明”空壳小节及其操作指引、AI 声明。备份数为 1。
- 对该文件调用 `present`：被拒绝，错误文本包含“净稿：present 已拦截”与 `[第 9 行] 要求读者自行填写的占位提示：“待补充”`；交付未发生。
- 调用 `jinggao_restore(path=live-demo.md)`：返回恢复成功并消耗 1 条备份；重新读取文件，原始 AI 声明和过程小节确实回来了。
- 再调用 `jinggao_finalize(mode=fix)`：成功清理 5 项、留下 1 项 blocker，生成新的备份；返回严格 lossless JSON（此前发现工具返回带 `undefined` 导致宿主校验失败，已修复并加回归断言）。
- 用 `pwsh` 在可见工作区写 `live-shell-demo.md`（含 AI 声明）：插件 `auto-shell` 自动清理并记录 `removed: 1, cleaned: 1`，重新读取只剩标题和营收事实。

### 3.3 Word / Excel / PowerPoint

将 4 份脏夹具复制到测试目录后，通过已安装的 `jinggao_finalize(mode=fix)` 处理：

- 共处理 4 份，自动去掉 32 项，留下 6 项 blocker（DOCX 占位符；PPTX 占位符 + 演讲者备注；两个 XLSX 的占位符/隐藏表）。
- 用 Python 原生库重新打开通过 ZIP CRC 校验的清理结果：
  - DOCX：`python-docx` 可打开；段落只剩正式标题/事实/来源/合规提示/占位 blocker；“使用说明”小节消失；作者为空；原始 fixture 的加粗 run 在自动化测试中验证保留。
  - PPTX：`python-pptx` 可打开；幻灯片 1 过程话术去掉并保留来源；幻灯片 2 占位符保留并阻断；演讲者备注没有被擅自删除（因此仍阻断）。
  - XLSX：`openpyxl` 可打开；AI 声明与操作说明单元格清空、来源与数字/公式结构保留；`待补充` 保留并阻断；隐藏工作表仍为 hidden（未擅自取消隐藏，阻断）。
  - ZIP：4 个文件 `zipfile.ZipFile.testzip()` 全部返回 `None`。
- 本机没有安装 Microsoft Word、LibreOffice 或可用的 Office 渲染器，**未做 Word/PPT/Excel 的页面渲染截图或版面走查**。

### 3.4 PDF（真实中文文本层）

- 用本机 Chrome headless 将含 `以上内容由AI生成，仅供参考。` 的中文 HTML 打印成真实 PDF（不是测试里手写的假 PDF）。
- `jinggao_finalize(mode=check)` 对该 PDF 返回 `needs_review`，finding 为 `pdf-residue`（第 1 页，摘出该句）；文件字节未被修改。
- 用 `jinggao_finalize(mode=fix)` 清理同一 HTML 源，再用 Chrome 重新导出 PDF；新 PDF 检查返回 `pass`（`blocked: false`，`findings: []`）。
- 扫描件/加密件/无文字层 PDF 无法验证时返回 `unverified`，不会冒充通过（自动化测试覆盖）。

### 3.5 插件自身文档被误伤与修正

- 开启插件后更新 README 时，旧规则把 README 里说明性引用的“待补充”当成 blocker（误报），没有改字但产生错误报告。
- 已收紧占位符判定：真实缺口（单独占位、标签后占位、段末短缺口、括号占位）仍阻断；正常叙述里引用这些词不再阻断。新增回归测试后，`README.md` 与 `README.en.md` 复检均返回 `pass`。

## 4. 用户体验审阅

通过独立只读 subagent 做了一次 UX/产品审阅。已采纳并修复：

1. **关闭总开关时 `/audit` 仍写回**：改为总开关关闭时只读，界面按钮与提示随状态切换（开启=扫描并清理；关闭=只读检查），并加集成测试。
2. **恢复目标不清、恢复后旧报告不失效**：备份记录绑定会话；界面按钮显示文件名、悬停显示路径/时间；恢复后追加“已从备份恢复 / 已恢复，需复检”的新报告；恢复按钮只处理当前会话的备份。
3. **只读检查显示“已自动去掉”**：现在区分“已清理并写回”和“可清理（尚未写回）”，后者用琥珀色并说明未写回。
4. **严格闸门说明与状态矛盾**：改为三态说明（总开关关 / 开+严格关 / 开+严格开），并说明严格关闭时占位符与 PDF 正文残留仍阻断。
5. **加载/连接失败被显示成确定的开关状态**：工具栏新增“读取中 / 重试”状态；失败时禁用开关与扫描/恢复，显示上次状态并自动重试；POST 失败回滚到前一快照。
6. **浮层键盘与动态反馈**：打开聚焦关闭按钮、Tab/Shift+Tab 困在浮层、Escape 关闭后回焦触发按钮（外部点击不抢焦点）、提示区 `aria-live="polite"`、恢复确认状态有读屏文本、支持 `prefers-reduced-motion` 和 `forced-colors`。

其它已修正小项：README 的“一键恢复”改为两步确认；界面版本从 `v0.1` 改为 `v0.1.0`；补齐本验证文档。

## 5. 尚未验证 / 已知限制

- **视觉与真实交互**：桌面会话处于锁屏，CUA 返回 `SESSION_LOCKED`，没有真实截图，无法确认按钮在浅/深色、窄/宽屏、浏览器缩放下是否拥挤/遮挡，也未做真实鼠标/Tab/读屏操作；实际观感需解锁后在当前 GUI 复核。
- **真实浏览器 HTTP 认证**：路由只在内存宿主集成测试里验证；未用真实登录态调用 `/api/dsh-jinggao/*`。
- **Office 版面渲染**：无 Office/LibreOffice 渲染器；仅做 ZIP 完整性 + Python 库重开，不等同于视觉排版验证。
- **真实 `present` 放行**：本机实测拦截路径；放行路径由宿主集成测试覆盖，未在真实会话中再交付一份合格文件。
- **Shell/文档工具自动清理**：Markdown 的 `auto-shell` 已在本机实测；Office 由 `document_convert/recalculate` 生成后的自动清理和 SSH/远端执行主机路径未在本机实测，依赖同一包装逻辑，远端文件可能绕过写入后清理（`present` 本地路径仍会复检）。
- **PDF 抽取边界**：真实 Chrome 中文 PDF 已验证；扫描件、加密 PDF、缺少 `ToUnicode` 的嵌入字体仍只能标 `unverified`；不重写 PDF 字节。
- **Office 结构边界**：批注/修订/演讲者备注/隐藏表只报告不自动删；Word 嵌套 Textbox 只清最内层；母版/版式、图表/公式缓存不做全面重写；ZIP64/加密 OOXML 会报解析失败。
- **市场发布**：GitHub 公开仓库与 Release 已发布，dsh.so 已提交并等待审核（尚未上架）；npm 仍未发布。最新状态见下方第 6 节与 [PUBLISHING.md](PUBLISHING.md)。
- **过审承诺**：插件减少过程痕迹与未完成项，但不代替事实核查、专业审阅、合规审查，不保证任何机构一定通过。

## 6. 发布验证（2026-12-20 晚更新）

- **GitHub 账号**：通过 Chrome 页面确认已登录 `Ziarant`；GitHub 要求 sudo 二次确认时由用户在 Chrome 完成，未在对话或日志中传递密码/验证码。
- **公开仓库**：<https://github.com/Ziarant/dsh-jinggao>（Public，MIT，默认分支 `main`）；已加六项 topics。最终代码提交：`6ad720d87726`（`fix: avoid raw-IP URL literal in loopback parser`），此前为 `6ebb629b0fcf`。
- **GitHub Release**：<https://github.com/Ziarant/dsh-jinggao/releases/tag/v0.1.0>，资产 `dsh-jinggao-0.1.0.tgz`（约 163 KB，30 个文件，解包后测试通过）。
- **dsh.so 检查**：提交页格式校验 Pass（public/active 仓库、README、MIT、dsh manifest、dsh.bundle、合法插件 id）。安全预览：0 Critical / 1 Warning；警告指向 `new URL(..., 'http://127.0.0.1')` 被误读为外连，实际只是路径解析用的虚拟基址。已改为 `http://localhost` 并推送；重跑测试 11/11 通过。审核时以服务端重新扫描结果为准。
- **dsh.so 提交**：已点击 **Submit to dsh.so**，页面显示 `✓ Submitted` 且提交按钮禁用；回执 id `ziarant-dsh-jinggao`。提交说明：先进入审核队列、列出为 Declared，维护者合并后才进入公共注册表。提交后立即查询 `/artifact/ziarant-dsh-jinggao/` 与 CDN 单插件 JSON 返回 404，`plugins-index.json` 暂无 `jinggao` 记录，故**不能报告为已上架**，只能报告为“已提交、待审核”。
- **npm**：仍未发布，`npm whoami` 未登录；dsh.so 提交不要求 npm。

## 7. v0.1.1 修订验证（2026-12-24）

问题来源：用户反馈导出的《型号规格划分说明（修订建议稿）》仍出现“文件定位”提示框（“本文件是……的修订建议，依据……编制”“……取自……，……取自……”“正式提交前，……应由……共同确认，并与……保持同一数据源”）、`修订建议稿` 状态副标题、`对应反馈/编制日期` 与 `核对依据` 抬头。原文件未改动；验证全部在副本上进行。

### 新增/修正规则

- **文件定位/编制过程小节**：新增 `文件定位`、`文档定位`、`本文定位`、`文件用途`、`编制说明`、`编写说明`、`修订说明`、`起草说明`、`拟稿说明`、`修订记录`、`版本记录`、`修改记录` 等标题识别；Markdown 遇到此类明确过程标题时整节移除，不再要求每一句都命中强规则。
- **编制抬头/状态**：`修订建议稿`、`送审稿`、`征求意见稿`、`讨论稿`、`报批稿`、`申报稿` 等状态标签；`对应反馈：… | 编制日期：…`、`核对依据：…` 等抬头。
- **Word 结构清理**：识别“单行单列、无图片、第一段为文件定位/编制说明标题”的提示框表格，整框移除（含底色、边框与空段落）；被完整清空的普通段落整段移除；被清空的顶层空表移除。真实数据表不动。
- **Markdown 管线修复**：只有包含 `| --- | --- |` 分隔行的连续管道行块才按表格处理，避免把“对应反馈：… | 编制日期：…”拆成两格而留下 `| 编制日期` 残片。
- **占位符误报修复**：`（建议）`、`（可选）` 等普通编辑限定语不再触发 placeholder blocker；`（请填写公司名称）`、`（待补充）`、`（此处填写日期）` 等真实缺口仍阻断。
- **提示词加固**：系统提示明确禁止文件定位/编制说明/对应反馈/核对依据、数据拼装说明、提交前内部协作待办与修订建议稿等状态副标题。

### 本机验证结果

- 自动化：`npm run check` 通过；`npm test` **14/14 通过**（13 个引擎测试 + 1 个宿主集成测试）。新增：Markdown/HTML 文件定位与管道行回归；DOCX 单格提示框整体移除且保留真实数据表；`（建议）/（可选）` 不误报。
- 在真实文档副本上通过重新加载后的已安装 `jinggao_finalize(mode=fix)` 验证：`status: cleaned`，自动去掉 4 项（`meta-callout-table` 1 项、`draft-status-zh` 1 项、`doc-header-meta-zh` 2 项），**0 blockers**。
- `python-docx` 重新打开清理结果：段落由 43 变 40；可见首段为“型号规格划分说明”，其后直接进入“一、划分原则”；题头中的“修订建议稿”“对应反馈…| 编制日期…”“核对依据…”全部消失；表格由 3 个变 2 个（文件定位提示框整体消失，11×7 与 7×5 两张真实数据表保留）；正文结论、参数、业务建议与“（建议）/（可选）”措辞保留。
- 对清理后的完整正文检索 `文件定位 / 修订建议稿 / 对应反馈 / 核对依据 / 本文件是CH1.5 / 正式提交前 / 取自2.3.1 / 编制说明`，均为 0 命中。
