# Vane

Vane 在 Magpie 里实时显示请求从 Agent 到供应商的流向。点击请求可在原行查看路由尝试、耗时、模型和 Token 用量。也可以把看板在浏览器全屏打开，放在副屏上查看。

## 安装

在 Magpie 的「插件」中添加 `npm:magpie-vane`，然后打开侧栏「Vane概览」。

打开画板右上角的设置可分别配置内嵌和副屏。外观方案支持修订与回退。供应商默认使用通用图标，可在「节点图标」导入个人图片并绑定；「关于」列出可由 `magpie tools` 发现的命令。Vane 完整备份 ZIP 可在设置中导出和恢复，包含两端设置、外观修订和个人图库。

Vane shows live request flow from agents to providers in Magpie. Expand a request in place to see routing attempts, timings, models and token usage. You can also open the dashboard in your browser for a second display.

In Magpie’s Plugins page, add `npm:magpie-vane`, then open Vane in the sidebar.
