# Vane

Vane 在 Magpie 里实时显示请求从 Agent 到供应商的流向。点击请求可在原行查看路由尝试、耗时、模型和 Token 用量。也可以把看板在浏览器全屏打开，放在副屏上查看。

## 安装

在 Magpie 的「插件」中添加 `npm:magpie-vane`，然后打开侧栏「Vane概览」。

打开看板右上角的设置，在「画布外观」和「节点展示」中切换内嵌或副屏。外观方案可整套启用，也可独立选择六款动态背景、四种中心形象和六种节点样式。每种形象有四个独立动作，可绑定空闲、请求中、成功和其他结果。内嵌和副屏可分别选用同一方案的不同修订。供应商默认使用通用图标，可在「节点图标」导入个人图片并绑定。导入 PNG、JPEG、WebP 时自动提取主色，节点的「跟随图标」配色在浅色与深色主题分别适配。图标主色随完整备份和同步传递，手动颜色优先。「关于」列出可由 `magpie tools` 发现的命令。

设置改动可实时预览。用左上角返回或按 Esc 离开设置时保存。各页的「恢复默认」只重置该项说明列出的内容。恢复节点绑定会保留图库。保存失败时草稿留在当前页，可修改后重试。

旧版外观和备份可继续导入。使用新分项后，含这些配置的备份和同步快照由 0.5.0 或更新版本读取。

在「备份同步」导出或恢复完整 ZIP，或连接专用 HTTPS WebDAV 目录。同步快照在本机加密，包含两端设置、外观修订、图库和绑定。首次设置请使用与 WebDAV 应用密码不同的同步口令。各设备使用相同的同步口令。展开「最近同步详情」可核对同步时间、方向与快照信息。

「自动同步」可设为关闭或自动接收，支持条件写入的目录还可开启自动双向。服务器没有备份时，自动接收会等待首份快照。普通目录也可用「立即同步」对比并确认上传或恢复。

「立即同步」先显示两端变化和同步方向。已有服务器快照时，只有默认配置的本机会优先预览恢复。需要主动拉取时，选择「从服务器恢复」并确认。

Vane shows live request flow from agents to providers in Magpie. Expand a request in place to see routing attempts, timings, models and token usage. You can also open the dashboard in your browser for a second display.

In Magpie’s Plugins page, add `npm:magpie-vane`, then open Vane in the sidebar.
