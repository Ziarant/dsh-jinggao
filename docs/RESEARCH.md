# 市场调研：文件对外定稿 / 清理类 DSH 插件

检索时间：**2026-12-20**。范围：DSH 社区市场 `dsh.so`（页面显示收录 38,268 个条目）、`dshplugin.online`、`dshplugin.store`、`dshhub.org`、npm 以及公开网页搜索。以下为公开检索能确认的情况，不等于穷尽整个生态。

## 结论

- 市场上已有 **文档元数据清理**（`dsh-finalize`）、**聊天/文章去 AI 味**（`dsh-showshowwei`、`dsh-humanizer`）、**会话导出**（`dsh-export-session`）、**文档批量处理/转换**（`dsh-doc-batch`、`docx-lab-plugin`）等相邻能力。
- 截至检索时，没有找到一个同时覆盖 **六类格式 + 输入框常驻开关 + 成稿可见话术清洗 + 未完成项硬闸门 + 自动备份恢复** 的公开插件。最接近的是 `dsh-finalize`，净稿定位为其互补的“成稿内容与交付门禁”层，而不是重复它的元数据清理。
- 官方 DSH 当前内置的是可配置的插件市场索引（本机预置 `cdn.dsh.so/market/index.json` 与 `cdn.dsh.so/market/top-rank.json`）；未发现 DeepSeek 官方的统一“应用商店”提交通道。社区首选提交入口是 `dsh.so/submit`，另有多个社区目录自动索引或接受提交。

## 最接近的公开方案

### 1. `dsh-finalize`（最接近；MIT）

- 仓库：<https://github.com/hengyun721/dsh-finalize>
- 索引页：<https://www.dsh.so/zh/artifact/dsh-finalize/> · <https://dshplugin.online/plugins/hengyun721--dsh-finalize>
- 版本：v0.10.0；DSH 0.3.0-rc.2 上被 dsh.so 标记为 L5 运行验证通过。
- 能力：`present`（及可配置发送工具）前清理 docx/pptx/xlsx/odf 的 creator/description/Application/模板日期/缩略图等指纹；重算可推导统计；报告批注、修订、隐藏内容；标点检查；检测并清除灰色 run 底纹。PDF 只读报告，不重写。
- 差异：它处理的是“文件属性与审阅元数据”，不识别正文里的过程话术/文件操作指引，不覆盖 Markdown/HTML；没有输入框开关；报告主要进侧栏，不阻断交付。净稿在 **成稿文字、开关、交付前硬闸门、可恢复备份、额外格式** 上补位；净稿同样清理 Office 元数据，但范围较保守（作者/应用/模板/草稿属性/缩略图）。

### 2. `dsh-showshowwei` / 去 AI 味润色

- npm：<https://www.npmjs.com/package/dsh-showshowwei> · 目录：<https://www.dshplugin.store/plugin/Aampidy/dsh-showshowwei> · 仓库：<https://github.com/Aampidy/dsh-showshowwei>
- 做法：拦截 `llm/stream` 的最终回答文本，交给独立子 agent 按技能润色后再落库显示。
- 差异：处理聊天回答文风，不区分落盘成稿/过程稿，不覆盖 Office/PDF 文件，也不控制 `present`。净稿不调用额外模型、不改写业务文风，只删除过程性内容。

### 3. `dsh-export-session`

- 目录：<https://www.dshplugin.store/plugin/awol2005ex3/dsh-export-session>
- 做法：把会话导出为 md/docx/pdf（含前端动态库打印等）。
- 差异：解决“把对话带走”，不解决“带走的是终稿还是过程稿”，无内容清洗/交付闸门。

### 4. `dsh-doc-batch` 与 `docx-lab-plugin`

- `dsh-doc-batch`：<https://www.dsh.so/zh/artifact/dsh-doc-batch/>，批量替换、提取、合并、拆分、清洗与导出 Word/Excel/PDF。
- `docx-lab-plugin`：<https://www.dshplugin.store/plugin/eljcf/docx-lab-plugin>，原位填充模板、WPS 兼容清洗、无 Word 导出 PDF。
- 差异：面向批量操作/模板/格式兼容的工具箱，不负责判断一份成稿是否还带着 AI 过程话术，也不以“对外可交付”为闸门。

### 5. 相邻但不直接竞品

- `dsh-humanizer`：<https://www.dshplugin.store/plugin/DEEP-IOS/dsh-humanizer>，中文文本 AI 痕迹处理；非文档交付控制。
- `dshmindwrite`：长文写作与 Word/Markdown 导出；管写作工作流，不控制任意外部文件交付。
- `dsh-workspace-tidy` / `dsh-workspace-hygiene`：整理工作区过程文件；处理“文件放哪”，不处理“文件里写了什么”。
- `dsh-session-md-purge`：删除会话时回收该会话写过的 Markdown；不是成稿清理。

## 净稿的差异化定位

| 维度 | dsh-finalize | 聊天润色/去 AI 味 | 文档工具箱 | **净稿 dsh-jinggao** |
| --- | --- | --- | --- | --- |
| 控制对象 | Office/ODF/PDF 文件 | 聊天/文章文本 | 文档处理任务 | **六类落盘文件** |
| 正文过程话术 | 不处理 | 聊天回答有 | 不处理 | **句级删除 + 空壳小节清理** |
| 元数据/指纹 | 强 | 无 | 偶有模板清洗 | 清作者/应用/模板/缩略图等 |
| 输入框常驻开关 | 无 | 部分有配置项 | 无 | **有，立即生效并持久化** |
| 发现未完成项 | 报告 | 改写 | 不涉及 | **阻断 `present`** |
| 防绕过（直接写盘不走 present） | 仅交付钩子 | 不涉及 | 不涉及 | **写入后自动清理 + 交付前复检** |
| 备份恢复 | 依赖版本控制/无 | 不涉及 | 视工具 | **改写前自动备份，界面/工具恢复** |
| 额外模型费用 | 无 | 有（子 agent） | 无 | **无** |

## 发布渠道核查

1. **DSH 内置 Discover 索引（本机）**：`https://cdn.dsh.so/market/index.json` 与 `https://cdn.dsh.so/market/top-rank.json`，标题分别含 “DSH.SO Install-Verified & Security-Audited Plugin Market” 与 “DSH.SO Curated Leaderboard Plugin Market”。用户也可在设置里添加索引。
2. **dsh.so 社区提交**：<https://www.dsh.so/submit/>。提交仓库或 npm 包，需 DSH 字段、README、开源许可证、合法插件 id、可扫描源码、安全扫描通过；新条目先标 Declared，经独立实测后才可能升级验证等级。
3. **dshplugin.online / dshplugin.store / dshhub.org**：社区目录/索引，通常会抓取 GitHub 的 `dsh-plugin` topic 或 npm 包；具体提交入口以站点当时为准。建议先完成 GitHub + npm 发布。
4. **npm**：包名 `dsh-jinggao` 在 2026-12-20 查询返回 404，可用。本机 `npm whoami` 返回未登录，因此尚未发布。

## 命名

- 中文名：**净稿**（干净的成稿）。
- 英文名：**Clean copy**（对外可发的成稿副本）。
- npm 包名：`dsh-jinggao`；Loader 行 id：`jinggao`。
- 命名避开“去 AI 味/人类化/反检测”这类误导性表述：插件做的是成稿清理与交付门禁，不承诺检测分数或作者身份。
