---
id: IMP-EMP-20261210-01
kind: IMP
---

# Plugin Sync 首版实施

产品范围、界面行为与验收条件见[开发与验收清单](../04-项目资料/04-项目协作资料/01-协作包/COL-EMP-20261209-01-插件数据同步/03-迭代资料/2026-12-09/README.md)。正式入口位于源码工作树 `plugins/plugin-sync`。首发候选版本为 0.1.0。

| 工作项 | 核验依据 | 状态 |
| --- | --- | --- |
| 同步内核 | Bun 集成测试覆盖 HTTPS、强 ETag、并发更新、缺失文件保护、逐项恢复和还原。WsgiDAV 4.4.1 独立验证推拉 | 已通过 |
| 配置适配与设备路径 | 三包四资源、字段级合并、设备独立绑定、`reportedAt`、Windows 中文空格路径、文件读写 | 已通过自动化验证 |
| 页面与工具 | Chromium、WebKit 的沙箱 iframe 均通过搜索、设置、自定义路径、删除和主题切换。Magpie 0.1.6028 实际侧栏打开首页、支持插件和关于。两个发行制品均注册六项工具，状态工具可调用 | 已通过所列用例 |
| 跨设备 | macOS 来源端向真实 HTTPS WebDAV 上传，独立 Linux ARM64 虚拟机恢复七项连接记录，两家 Hydrogen 分别通过目标 Magpie 实调 | 已通过 |
| 市场 | ZIP 和 npm 0.1.0 已发布并回下载校验。社区目录 PR #2283 已提交，市场验收需要上游收录并从发现页安装 | 见[发行记录](REL-EMP-20261210-01-Plugin-Sync-0.1.0.md) |

### 复测依据

- 最终提交的集成测试共 7 项、39 条断言。相同提交在 GitHub 托管的 Windows 和 macOS runner 通过。[跨平台 CI](https://github.com/gzers/ezio-magpie-plugins/actions/runs/48469363978)
- 两台不同操作系统之间按预设只交换加密快照。目标安装 `magpie-gemini-web@0.21.0`，通过本机 Magpie 单独指定 `ai-studio` 和 `gemini-web` 调用 `gemini-4-hydrogen`。首次复测发现 Studio 错误覆盖共享 HTTP 许可，已修复并新增回归。后续请求遇到 Unraid 生成服务停止，通过其管理接口启动后，两项均成功。目标是新建 Linux 虚拟机。
- 正式界面从 `packages/ui/` 复用设置布局、主题选择、按钮、下拉、弹窗和样式令牌。桌面 iframe 使用 `sandbox="allow-scripts"`。测试发现其会拦截原生表单提交，现已独立处理按钮和输入校验。受保护的页面操作仍校验来源与页面令牌。
- Chromium 与 WebKit 分别从沙箱页面填写 WebDAV 设置、测试、保存、预览、同步，并在零差异时再次确认。390、680、1100 px 三档下的路径表格均在容器内。Vane 原 WebDAV 回归 8 项全部通过（114 条断言，包含独立服务间的浏览器同步）。
- Vane 配置恢复遵循其备份校验和生成号规则，原 WebDAV 继续保留。跨平台 CI 的 Windows 文件操作与桌面资源管理器的目视复核分别记录。清单中仍为空框的组合项可依据对应现场验收补记。

### 目标端回读

真实 WsgiDAV 中共享了一份合成 Vane 配置和一张自定义 PNG。目标配置档通过 Plugin Sync 拉取两项内容，打开目标 Vane 设置页后核对了显示周期、节点绑定及图标服务返回的 PNG 原始字节。另在 macOS 调用正式 `open_folder` 操作，分别核对 Finder 窗口实际指向所选文件的父目录与绑定目录。
