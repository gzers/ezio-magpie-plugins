# 从一条请求读懂 Magpie 的路由决定

Vane 0.2.2 已经通过本机页面服务请求网关，读取活动快照、事件流、近期轨迹和用量账本。最小改动是在服务端补充一小组路由解释字段，让现有请求详情直接消费。内嵌和独立网页可以共用这份数据。普通页面桥接提供供应商列表与用量查询，逐请求详情来自网关。全局轨迹要求同机且有相应访问权。权限不足时应区分「无权读取」和「当前没有请求」。[页面桥接](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gui/pluginpage.go#L704-L725) · [网关轨迹](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gateway/trace.go#L1133-L1174) · [Vane 服务入口](https://github.com/gzers/ezio-magpie-plugins/blob/315f928/plugins/page-vane/index.mjs#L168-L189)

## 当前能取多深

| 想回答的问题 | 来源与可用程度 | Vane 现状与候选改动 |
| --- | --- | --- |
| 谁发起、在哪个阶段、几个请求并发？ | `route-events/snapshot` 加 SSE 给出在途路由 ID 和阶段。结束后由账本保留请求结果。 | 已接。保留拓扑与实时流向。选中某次请求后锁定它的 ID，其他并发继续更新主图。 |
| 最终用了哪个模型？ | `Route.model` 是请求名，`Try.model` 是尝试选定名，`Try.wire` 是发往上游的名字，`Try.served` 是对方回报名。`routed`、`swapped`、`upstream` 在有证据时分别补充远端路由组、回报差异、上游归属。 | 已显示请求名与回报名。当前投影把 `wire || model` 合为一项。建议分开保留，两者一致时收起重复文本。回报名不同不单独计一次改道。 |
| 当时为什么选这个候选？ | 轨迹可直接给 `order / left / tries`，并按场景给 `group / rule / nested / affinity / pinned`。候选的 `window / rest / barred` 等解释排除原因。 | 已有候选顺序、匿名席位与尝试列表。增补有明确依据的一句理由，展开才列候选。一次尝试仍可能有多个候选。候选与尝试按席位和模型唯一对应，有歧义就保留未知。 |
| 改道以后，用户最终看到什么？ | 逐次 `Try.status` 和渠道说明中间发生了什么；请求级 `done / status / canceled / fail` 说明最终结果。 | 现有单请求回放可复用。区分同渠道换席、同席重试、跨渠道接手、客户端取消。候选排序本身不代表已经尝试。 |
| 慢在哪段，什么时候看到正文？ | `Route.ttft / firstText` 是从请求开始的里程碑；`Try.net / ttft / ms` 属于单次尝试。原生 `timeParts` 还会用发送、首字节、首内容及结束的边界计算分段。 | 当前第三段只取 `net.wait` 却标作「供应商」，遗漏首字节之后的首内容等待及输出。优先修正标签和分段。没记录首正文时留空，请求和尝试分别标明起点。 |
| 输出有多快，走的是哪种推理强度？ | `Route.effort` 与 `Try.effort` 可说明请求值和实际发送值。在途速度由同次尝试连续 `estTok / contentAt` 增量估算。结束后原生 `rowSpeed` 根据输出、推理和有效时间窗给出测算值、下限或无样本。 | 保留节点的活动模型与速度。在详情分别标「约」「≥」及结束后的速率；没有可靠样本时收起数值。窗口账本也返回 `provider_speeds`，其聚合口径与实时单请求速度分开展示。 |
| 上下文被谁占用，缓存帮了多少？ | `prompt.tokens / window / counted / turns / parts[].items[]` 支持总量、占比和分类大项。缓存读、写、非缓存输入从 `usage[]` 取得；命中率需要计算，未知缓存计量的样本应排除。 | 已有分类条和最大类别。候选新增「工具结果占多少」「哪类最长」的排序与明细，默认只显示类别及数量。窗口未知时显示 Token 数；分类估算与总量计数分别标识。 |
| 能按会话、账号或日期回看吗？ | 明确的 `session / kind` 可用于按会话归组和标用途。账本可给较长窗口的终态及已定价金额。`accounts` 可读当前可见席位，`quotas` 视权限与渠道支持返回。今天的席位统计需覆盖当天尝试。 | 建议后续放到渠道或会话详情，标明「当前」「近期」和所选时段。过期轨迹只展示账本仍能证明的部分；会话 ID 在服务端转为不透明标识。 |
| 请求正文、会话标题、旧日完整轨迹、路由组节省费用呢？ | 原生 GUI 单独访问 `/api/gateway/call`、`session-titles`、`history`、`route`，并对轨迹补充 `sessionTitle / cost / priced / alone`。这些 GUI 字段没有出现在已核对的页面桥接中。 | 正文和完整历史诊断保留原生入口。普通插件到原生某条记录的深链接仍待验证。账本费用可按 `priced` 使用；组内节省额需要额外的反事实定价。 |

[路由与候选、尝试字段](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gateway/trace.go) · [实时事件与访问范围](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gateway/route_events.go#L18-L44) · [窗口账本](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gateway/usage_api.go) · [原生耗时拆分](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gui/assets/plugins/routing/client.js#L1882-L1919) · [速率与缓存](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gui/assets/plugins/routing/client.js#L646-L717) · [上下文摘要](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gateway/prompt.go#L44-L90) · [GUI 附加字段及历史入口](https://github.com/yetone/magpie/blob/v0.1.5837/internal/gui/trace.go) · [Vane 现有投影](https://github.com/gzers/ezio-magpie-plugins/blob/315f928/plugins/page-vane/projection.mjs#L79-L123)

## 本机覆盖与边界

2026-12-06（上海）使用 Vane 同样的本机网关路径只读抽样。`GET /v1/magpie/trace?after=0` 返回 15 条轨迹、15 次尝试。15 条均有候选、回报模型、会话标识、推理强度、上下文和首内容计时；15 次尝试均有 `wire` 与 `net`，5 次有 `firstText`。当天本机转发账本的最近 50 行可关联这 15 个不同路由 ID。随后活动快照返回 0 条。采样只记录覆盖数。

本批次规则命中、亲和、被排除候选和多次尝试均为 0。上述条件字段由宿主源码确认。后续用隔离样例覆盖多尝试、换席、模型差异、取消、缓存未知以及轨迹淘汰，再用相同记录逐项对读原生页。事件 ID 与整数轨迹 ID 按现有 base36 规则转换，网关进程切换时重建关联。对账本覆盖不到的尝试，详情只显示留存事实。

## 首轮原型建议

点一条最近请求，在现有详情位置先给一句结果，再给尝试时间线和一条按时间排序的耗时条。模型、计量与上下文按需展开。单次成功保持安静，额外尝试只突出发生变化的节点，状态同时用文字标明。同一套层级覆盖横屏、9∶16 竖屏与独立网页；竖屏在原详情区切换，不增加整页高度。

用三种记录评审。① 首次答复，能读出哪个渠道回答、何时出现首内容。② 首次 429、第二渠道答复，能读出哪次失败和用户最终是否收到回答。③ 仅剩账本，能看见最终模型及耗时，并知道尝试过程已过留存期（原因未知时写「尝试过程未留存」）。第二种为设计样例。首轮优先解决这三个问题，再决定会话趋势、账号额度和上下文大项是否进入下一版。
