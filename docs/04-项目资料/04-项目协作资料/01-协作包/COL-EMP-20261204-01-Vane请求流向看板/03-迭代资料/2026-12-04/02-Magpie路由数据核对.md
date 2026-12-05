# Vane 能从 Magpie 读到什么

核对日期为 2026-12-04。此时本机 Magpie 为 `0.1.5631`，对应公开源码提交 `35b630e1`。本机已安装的 Usage Board 为 `0.2.0`，其 `server.mjs` 与社区提交 `092e25d1` 的该文件逐字节相同。以下是首轮功能与原型的技术依据。[Magpie 版本源码](https://github.com/yetone/magpie/tree/35b630e1b0302f0ed655501a41a813ea6ef82288) · [Usage Board 版本源码](https://github.com/magpie-community/plugins/tree/092e25d1982b43f9887f98522e5a1bb04df14618/packages/page-usage-board)

## 同一个界面的三层数据

| 问题 | 建议的插件读取方式 | 能呈现到什么程度 |
| --- | --- | --- |
| 过去 24 小时，流量从哪里来、往哪里去？ | 宿主服务分页读取 `GET /v1/magpie/usage/requests?period=last%3A24h&via=through&computer=this` | 用同一条账本行中的 `agent` 与 `provider` 汇总来源和去向，两侧边际总计自然相等。`req / model / wire / served` 分别表达客户端请求、供应商模型、实际发出的模型名覆盖和厂商回报的模型。|
| 这一刻是哪条线在转发？ | `GET /v1/magpie/route-events/snapshot` 返回 `active`、`routes`、`cursor`，再用 `/v1/magpie/route-events?after=<cursor>` 订阅 SSE | 可看到开始、尝试、首次输出、一次尝试结束和请求终态，按 `id` 更新同一条请求。可得 `agent`、已知 `provider`、模型、`attempt`、`fallback`、状态及耗时。阶段为 `started` 尚无候选落实时，只点亮客户端到网关。|
| 点中一条请求，为什么选择这个渠道？ | 本机宿主按需读取 `GET /v1/magpie/trace`，从返回的路由集合中选中对应 `Route` | `order` 描述已排序候选，`left` 为被排除候选，`tries` 按实际发出顺序记录尝试。用席位 `id` **和** `model` 将尝试与候选对应；可解释有记录的亲和、固定账号、排序、限额、回退、最终状态，以及耗时与用量。|

静态插件页的 bridge 只开放 `usage:summary`、`usage:day` 和 `providers:list`。`usage:summary` 的时段取今日、7 日或 30 日，供应商列表仅含名称、ID。iframe 的 CSP 设有 `connect-src 'none'`。Vane 可参考 Usage Board 在 `server()` 启动插件服务，由宿主侧取数，在页面服务上返回聚合或脱敏后的视图。原型用固定样本模拟三层数据。[可用 bridge](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage.go#L641-L686) · [iframe 网络边界](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage.go#L248-L272) · [Usage Board 宿主](https://github.com/magpie-community/plugins/blob/092e25d1982b43f9887f98522e5a1bb04df14618/packages/page-usage-board/index.mjs) · [页面入口](https://github.com/magpie-community/plugins/blob/092e25d1982b43f9887f98522e5a1bb04df14618/packages/page-usage-board/page/boot.js)

## 转发光点何时可以显示速度

`route-events` 提供请求身份、当前尝试、供应商和阶段，可用来确定哪条线正在转发。输出量需要本机完整 `Route` 的连续快照。`estTok` 是 Magpie 按供应商和模型估算的累计输出 Token，`contentAt` 是最近到达内容的毫秒时间戳，`bytes` 还包含协议封装。`estTok` 为零或省略时，此次快照缺少有效估算。[事件字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L52-L67) · [本机 trace 的三个字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L183-L188) · [原生页面对估算值的说明](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L5123-L5128)

Vane 把前后两份快照限定在同一网关、同一请求、同一次正在输出的尝试。估算量和内容时间均增加时，用 `1000 × ΔestTok / ΔcontentAt` 得到该间隔的约值。每次换席、改道或重新同步都重新取样。数据不足时显示「输出速率待测」，光点按中性速度走完当前路径；仅有事件权限时也可以展示已确认的活动。原型用固定样本演示这一口径，供应商的实际覆盖和宿主采样节奏留待插件接入验证。[本轮功能清单](04-功能清单.md)

## 数据怎样变成线宽、动效和数字

- **请求与成功率。** 首屏统计本机已转发请求。`via=through` 排除直连会话、客户端上报、自测及本地提前拒绝，`computer=this` 排除同步来的其他设备。账本的 `handed_on` 行描述失败后交给下一次尝试的过程；只有终态行计一次请求。终态再分成功、失败、客户端取消。若成功率采用“成功 ÷（成功＋失败）”，旁边单列取消数，分母为零时显示 `—`。历史缺字段时优先采用 Magpie 整理过的账本。普通分页默认 100 行、上限 500；聚合应覆盖整窗，读取中或分页失败时保留上次完整结果。持续同步可用 `cursor` feed 的稳定 `id` 更新，并处理 `deleted`。[请求接口](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/usage_api.go#L64-L103) · [来源过滤](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/ledger.go#L125-L182) · [终态计数](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L1058-L1083) · [分页上限](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/request_page.go#L1006-L1013) · [增量语义](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usageapi/feed.go#L26-L62)
- **连线权重。** 用 Magpie 的 `in + out` 表示 Token 流量；缓存读取、写入单列。提前失败但确实产生用量的尝试，把实耗归到对应渠道。因此一条边可以有 Token 消耗而无最终答复数。涉及右侧多渠道时应分别归属各次实耗。别再把已含在输出中的推理量相加。请求缓存命中率按 `cache_read ÷ (in + cache_read + cache_write)`，忽略缓存计数未知的样本；无有效输入显示 `—`。整窗命中率用两项总量相除。[用量字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L57-L100) · [Token 口径](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L740-L741) · [命中率](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L974-L996)
- **实时与改道。** `attempt > 1` 表示本次请求已经到了下一次尝试；只有两次尝试的供应商不同才显示“切换渠道”，相同供应商可能重试或换席位。事件中的路由 `id` 是 base36 字符串，与详情十进制 `id`、账本 `route_id` 联动前要统一表示，只关联同一网关实例。SSE 留存 512 次变更，心跳约 15 秒，游标过期会给 409 或 `reset`；重新取快照并用其完整列表覆盖活跃状态。采集断开时显示实时不可用，恢复后按快照更新。截图的“请求、改道、Agent 收到的错误”是 `trace.totals` 自网关进程启动以来的累计；其中改道数统计失败并交给后继的尝试，与 24 小时内成功获答前经过重试的请求数口径不同。[快照与事件定义](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L18-L107) · [断线恢复](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L244-L319) · [累计计数](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L1015-L1034)

## 截图中的哪些细节能复用

| 截图元素 | 可以怎么呈现 | 缺失时的显示 |
| --- | --- | --- |
| Codex → Magpie → 供应商 | 显示 Magpie 记录的 `agent`。按选中请求显示 `tries` 和结果，多个席位可归同一供应商。`req` 保留请求名，`served` 可注明厂商回报名 | 若 Codex App 与 CLI 只留下同一个 agent 标识，显示“Codex · 合并入口”。`served` 为空时显示请求或发送模型，并注明其身份。经过远端代理时，本机只能证实到已观测的最后一跳，除非上游明确回报 `upstream` |
| “启用 1 个”和选择理由 | `GET /v1/magpie/accounts` 中的 `provider/kind/on` 可按供应商统计当前启用数。解释选中请求时使用当时的 `group`、`order`、`left`、`affinity`、`pinned`、`tries`，如“当时仅一席可选”“首选限流后第二次成功” | 若仅有一个可见候选，文案写“本次有 1 个候选”；现在启用的数量不能还原过去配置。具体排除原因仅显示源字段能直接支持的部分 |
| “时间花在哪里” | `ms` 为总耗时，`ttft`/`ttft_ms` 是首次内容，可能是推理或工具调用；`firstText` 单列首次正文。每次尝试的 `net` 可细分网关内部、连接、发送、供应商首字节；首次内容与结束标记可补充输出段 | 不同供应商及插件 fetch 路径的 `net`、`ttft` 覆盖不同。仅有总耗时就显示总量；估算的各段不可重复相加，`flow_ms` 是输出速率估算使用的有效时间，不等同整段流式耗时 |
| “上下文窗口 · 已计数” | 详情可选取 `prompt.tokens`、`prompt.window`、`prompt.counted` 与 `parts[].kind/tokens`。`counted=true` 时总量由供应商计量，分类按比例折算；否则标“估算” | 窗口未知时只给量值；不返回 `parts[].items` 的文件名、工具名及对话片段 |
| “重放” | 用保存的尝试序列和阶段时间播放这次路由。只在有顺序证据的范围内重演；能展示同渠道重试和不同渠道接手 | 只剩账本时显示终态和实际消耗，标“尝试详情未保留”。回放期间有独立标识，后台不重发模型请求 |

[模型与账户字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L30-L78) · [候选和实际尝试](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L120-L156) · [启用状态](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/accounts_list.go#L108-L131) · [已有路由页的耗时分段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L1826-L1858) · [上下文计量](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/prompt.go#L43-L89)

## 详细路由能查多久

`/v1/magpie/trace` 可用 `after=seq` 增量读取；按返回的 `ids` 淘汰已移出集合的路线，网关进程 `pid` 改变时重取全量。通常保留最近 60 条，优先移走已完成的路线；高并发时最多临时留 120 条活跃路线。完整 trace 限本机读取，受预算、模型或账号限制的 key 会被拒绝。局域网事件流能在已开启的共享和授权范围内返回较少字段，无法提供候选账号和决策详情。[保留规则](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L964-L987) · [trace 读取范围](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L1073-L1096) · [Usage Board 的增量合并](https://github.com/magpie-community/plugins/blob/092e25d1982b43f9887f98522e5a1bb04df14618/packages/page-usage-board/server.mjs#L174-L253)

宿主另外可按需只读 Magpie 配置目录的 `routing/`。它按完成请求写入本地日 `YYYY-MM-DD[.分片].jsonl`，过日后压缩为 `.gz`；保留上限约 30 天，旧日总计 200 MiB，超限会提前淘汰。原生 GUI 的单日历史读取最多返回最近 2,000 条。这些文件属于此版本的内部存储格式，适合作为用户打开旧请求时的可选补充。优先在相关日期和相邻日按 `route_id` 匹配，缺页或文件不可读时，保留已知的账本终态。[存储和轮换](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/history.go#L3-L47) · [完成后落盘](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/history.go#L141-L170) · [原生历史页](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/trace.go#L650-L661)

## 实机核验与首版约束

本机只读请求核验了历史分页、活跃快照、SSE 握手、完整 trace 和账号列表。五项均返回 HTTP 200，SSE 的响应类型为 `text/event-stream`。一次检查中，内存 trace 与最近 100 条账本行有 55 个相同路由 ID。当天路由归档中既出现了多次尝试，也存在只给总耗时、缺少 `net` 分段的记录。本次仅检查字段、匿名计数和关联关系；多渠道交接的每种策略、远端授权、断线和高并发恢复，以源码合同为依据，仍需插件接入时验证。

首版建议插件服务仅供本机使用，只请求上述只读能力。提供给页面的数据限定为图表计数、模型与供应商名、当次匿名席位、状态和时间。原始 trace 可含文件夹、会话标识、提示词结构和供应商错误文本；账号列表含用户标识。服务侧先按字段投影，账号以本机匿名名表示，导出或分享也复用同一投影。若入口只剩受限权限，页面应标明数据范围和更新时间。生产服务沿用 Magpie 的本机地址及授权约束，实时流和历史文件的特权读取应与远程展示分开授权。
