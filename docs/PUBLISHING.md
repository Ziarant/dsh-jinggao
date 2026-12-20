# 发布指南

截至 2026-12-20，本目录是可直接安装的本地 DSH bundle，并已生成 `dsh-jinggao-0.1.0.tgz`（30 个文件，解包后 `npm run check` 与 11 个测试全部通过）。**尚未公开发布**：本机 `npm whoami` 报 `ENEEDAUTH`，也没有可用的 GitHub 仓库远程。以下为实际可执行的上架路径。

## 0. 发布前准备（需要你提供的账号/仓库）

1. 在 GitHub 创建公开仓库（建议名 `dsh-jinggao`，MIT），把本目录提交并推送；给仓库加 topic `dsh-plugin`。
2. 在 `package.json` 中补上真实的 `repository`、`homepage`、`bugs` 字段（当前刻意未编造）。
3. 登录 npm：`npm login`，再 `npm whoami` 确认。
4. 复核版权/作者：当前版权人为 `dsh-jinggao contributors`，可改成你的名字或组织。

## 1. 发布到 npm（其它市场的前提）

本包是 unscoped 包，`publishConfig.access` 已设为 `public`，无运行时依赖。

```powershell
cd D:\Harness\music\plugins\dsh-jinggao
npm run check
npm test
npm pack --dry-run          # 检查打包清单，不应包含 test/.tmp 等
npm version patch           # 或保持 0.1.0 首次发布
npm publish --access public
```

发布后验证：

```powershell
npm view dsh-jinggao version dist.tarball
dsh plugin --profile desktop add dsh-jinggao@0.1.0
```

> 若公司使用私有 registry/scope，请相应改名为 `@scope/dsh-jinggao` 并保留 `publishConfig.access=public`（如公开发布）。

## 2. 提交到 dsh.so（推荐首选市场）

入口：<https://www.dsh.so/submit/>

把 GitHub 仓库 URL 或 `dsh-jinggao` npm 包名粘贴进去，运行检查并点击 **Submit to dsh.so**。来源可以是 GitHub 或 npm；npm-only 条目同样接受。检查器会抓取仓库/tarball、执行格式校验与安全扫描，并生成 schema 条目。

提交时的硬条件（摘自 dsh.so 提交页，2026-12-20）：

- 至少一个 DSH 兼容信号：`package.json` 的 `dsh` 字段 —— 本包已有 `dsh.bundle.patch` 与 `dsh.client`。
- 有安装说明的 README —— 已有。
- 有 SPDX 可识别许可证 —— MIT。
- 合法插件 id：仓库名或 npm 包名匹配 `^[a-z0-9]+(-[a-z0-9]+)*$` —— `dsh-jinggao` 符合。
- 可扫描源码 —— `index.js`、`client.js`、`lib/**` 为纯 JS。
- 安全扫描通过 —— 不能保证无告警；本包会写用户文档、读本地文件、提供本地回环 HTTP 路由，但没有下载执行、硬编码密钥、外传网络请求或混淆代码。若扫描器误报动态正则或文件写回，按扫描报告补充说明。

提交后先显示 **Declared**；只有经独立版本兼容实测后才可能获得 L1–L5 验证等级。是否收录、多久验证由市场维护者决定，不能保证。

## 3. 其它社区目录

完成 GitHub + npm 后，可逐一提交/等待自动抓取：

- `dshplugin.online`（<https://dshplugin.online/>）：目录页面会索引 GitHub 仓库，可查看其首页提交入口。
- `dshplugin.store`（<https://www.dshplugin.store/>）：社区插件目录，通常从 GitHub/npm 同步。
- `dshhub.org`（<https://dshhub.org/>）：社区聚合页。
- Awesome DSH Plugin 列表（<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>）：按仓库说明提 PR 添加一行。
- 其它第三方市场（如 `dsh-plugin-shop`、`dsh-plugin-hub`）各有自己的收录规则；本包不依赖它们，按需提交即可。

## 4. 在 DSH 内让用户发现

用户安装后可在 **Plugins** 页面看到 bundle 与插件行，并有本项目图标和本地化描述。发布到 dsh.so / npm 后，用户可在 Plugins → Discover 用索引搜索 `dsh-jinggao`；也可在设置里添加自定义市场索引 URL。

## 版本与回滚

- 当前版本 `0.1.0`，`engines.dsh` 为 `^0.3.0-rc.2`（按本机实际运行版本下界声明）。
- 首次上线建议保留 `0.1.x` 补丁位处理扫描器/兼容反馈；每次发布前运行 `npm run check && npm test`。
- 若 npm 发布后发现严重问题：`npm unpublish dsh-jinggao@x.y.z`（限发布后 72 小时内，且受 npm 政策限制）或立即发布修复版本并 `npm deprecate` 旧版本。
