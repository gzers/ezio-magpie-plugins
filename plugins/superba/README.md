# Superba for Magpie 0.1.2

Superba 在 Magpie 中提供本地 Codex 网关、供应商配置和近期请求日志。供应商密钥、模型、普通推理及压缩设置由 Magpie 管理。一个插件入口服务所有配置组。

## 本机安装与试用

在 Magpie 添加 `npm:magpie-superba`。也可从 [GitHub 预发行](https://github.com/gzers/ezio-magpie-plugins/releases/tag/magpie-superba-v0.1.2) 下载 ZIP，使用随附的 `superba-SHA256SUMS.txt` 校验，解压到固定目录，再添加该目录。ZIP 下载需要私有仓库访问权限。升级固定目录安装时，先停用旧版本，在原路径替换文件，再启用。若已安装早期 npm 包 `ezio-magpie-superba`，先停用该条目，再添加 `npm:magpie-superba`。各安装来源共用本机网关和设置服务端口，请保持一个活动条目。

在 Magpie 侧栏打开「Superba 设置」。Magpie 插件宿主直接运行本地网关，安装本插件即可使用。三个页签分别管理以下设置。

在浏览器版 Magpie 中，请通过侧栏打开设置。浏览器版的「设置 → 插件」面板会提示该入口。

- **网关**控制当前监听并显示健康、Codex 接入情况和可复制的地址。默认端口 `43692`，可在「高级」更改。发生端口冲突时继续使用当前入口。「随 Magpie 自动启动」独立保存。旧版启用的规则迁移时默认保持自动启动。设置页使用独立的本机服务端口 `43694`。
- **配置**按组选择一个或多个供应商，通过各组开关决定新线程是否启用原生转发。工具后端可沿用各供应商的地址，或填写该 Krill 账号的 HTTPS `/backend-api/codex` 基址。主推理地址仍在「供应商 → 编辑」维护。
- **日志**显示最近 100 条网关和请求事件。可筛选原生工具与失败记录，向上滚动暂停跟随。停掉监听后仍可查看当前宿主的日志。宿主重启后重新记录。

使用独立 `CODEX_HOME`，沿用已验证的 Krill PAT 登录及其 `whoami` 地址。为试用配置加载可用的 Codex 模型目录，模型 ID 使用 Magpie 的完整 `供应商 ID/模型 ID`。本版的 `/models` 仍由 Magpie 处理。其 Codex 模型列表可能要求官方登录，此时可沿用 Magpie 已导出的 `model_catalog_json`。

```toml
model = "krill-1/gpt-6-astra"
model_provider = "openai"
openai_base_url = "http://127.0.0.1:43692/superba/backend-api/codex"
model_catalog_json = "/path/to/trial-model-catalog.json"

[features.context_management]
experimental_mode = true

[features.token_budget]
enabled = true
use_history_notes_extension = true
```

网关仅监听 `127.0.0.1`，使用已配置 Krill 供应商的 PAT 验证本地 Codex。它在第一次推理请求上通过 Magpie 的 `X-Magpie-Account` 固定 Key，并在 Magpie 确认实际应答供应商后开放该线程的原生工具请求。地址覆盖限于已登记的 Krill HTTPS 后端。绑定记录保存在当前 Magpie 配置目录的 `superba/threads.sqlite`，只包含线程及 Key 指纹、供应商 ID、后端和确认状态。

首版适用于显式选择 Krill 供应商的 Codex HTTP Responses。Codex 通常先尝试 WebSocket，遇到本地 `426` 后回退至 HTTP。单 Responses Key 自动绑定，多 Key 需要客户端提交可核实的 `X-Magpie-Account`，歧义时返回 `409`。同一线程更换供应商、Key 或原生后端后需另开线程。已有普通推理线程继续走 Magpie，历史和笔记只有确认绑定后才转发。停用规则保留设置，已绑定线程的原生工具返回路由停用。

首次接入或换端口时，从「网关」复制当前地址到 Codex。`/backend-api/codex` 仍可用于旧配置。要恢复直连，将 Codex 改回原来的 Magpie 地址。要停止本地监听，关闭「启用本地网关」。

## 界面与主题

页头主题菜单支持跟随系统、浅色和深色。跟随时继承 Magpie 的外观变化。设置行、开关、下拉和供应商节点选择器从 `packages/ui/` 构建到 `page/shared/`。在源码工作树运行 `bun tools/build-plugin.mjs superba` 生成文件，再用 `bun tools/build-plugin.mjs superba --check` 对照共有源文件。

## 图标

`magpie.page.icon` 使用单色 SVG，Magpie 侧栏用菜单文字颜色绘制。`magpie.icon` 使用已有的彩色 Krill 图形，供插件管理显示。

## 验证

在插件源码目录运行 `node --test tests/gateway.test.mjs` 和 `bun test tests/runtime.test.mjs tests/page-service.test.mjs`，可验证会话绑定、账号隔离、端口切换、冲突回退、日志、宿主重启和页面来源限制。

**Krill 原生验收仍待通过。** 2026-12-07 的 `0.1.0` 真实试用中，Krill 国内极速 `gpt-6-astra` 推理得到 `200`，`notes.write_file`、`notes.read_file` 和 `history.list_windows` 均收到上游 `404`。本版以隔离测试验证网关和设置页，原生写入、原样读回与跨窗口恢复仍需 Krill 成功回执。
