---
id: REL-EMP-20261210-03
kind: REL
---

# Plugin Sync 0.1.1

源码 `aeaf207e89a440ec0ee25398d7d65753caeeec81`，标签 `plugin-sync-v0.1.1`。发布制品由该提交的干净归档构建。

| 项目 | 验证结果 |
| --- | --- |
| macOS 桌面 | Magpie 0.1.6028 原生窗口、独立配置档、AX 读取。持续占用端口后出现失败提示，释放后单击「重试」打开同步内容。 |
| Windows 桌面 | 官方 Magpie 0.1.6028 x64，真实 WebView2 侧栏。占用端口的测试进程返回 HTTP 200，仍显示限时失败；释放后在原端口恢复，关于页显示 0.1.1。[Windows 与 macOS CI](https://github.com/gzers/ezio-magpie-plugins/actions/runs/48497108088) |
| 宿主和回归 | 两端各通过 11 项 Bun 测试；真实 Magpie Web 在隔离配置档重现并恢复。另核对默认端口延迟读取、并发启动、桥接超时和连续点击只触发一次重新加载。ZIP 与 npm 候选包独立安装后均可调用状态工具，六项工具齐全。 |
| 市场审核修正 | `plugin-auth.json` 复用宿主排他创建协议；`logins.json` 与 `plugins.json` 复用系统文件锁。对 `providers.json` 写入前复核内容，仍有不遵守同一锁的写入者在最后一次比较和替换间修改文件的极窄窗口。测试覆盖另一写入者更新凭据后应用或还原时保留其值。 |
| GitHub Release | ZIP 与校验清单已发布，已从 Release 回下载逐字节确认。[发行页](https://github.com/gzers/ezio-magpie-plugins/releases/tag/plugin-sync-v0.1.1) |
| ZIP SHA-256 | `c1c9f255401c468bc9cffafce3281b4c47b3be149260bf9cafb7545cba5d01b2` |
| npm 候选包 SHA-256 | `cc24b3a945afddd0f964ccf7b33e534ab8885eafdf84bef1952946a3031ff1e8` |
| npm | 已公开发布，`latest=0.1.1`。回下载 tarball 与候选逐字节一致，SHA-512 与 `dist.integrity` 相符。干净的 Magpie 配置档通过 npm 安装后，侧栏可打开，关于页显示 0.1.1。[npm 版本](https://www.npmjs.com/package/magpie-plugin-sync/v/0.1.1) |
| Magpie 市场 | 已修订双语文件访问说明、目录图标及 README；目录修订 `50e010f`。上游维护者复审与合并待完成。干净配置档从「发现」搜索尚未见目录卡片，收录后须复验。[市场 PR #2283](https://github.com/magpie-community/plugins/pull/2283) |

已开项目可固定到 `npm:magpie-plugin-sync@0.1.0` 回退。该版本不含本轮端口及并发写入修复。
