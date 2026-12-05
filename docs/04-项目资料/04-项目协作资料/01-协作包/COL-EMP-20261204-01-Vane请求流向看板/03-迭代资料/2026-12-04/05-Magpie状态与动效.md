# Magpie 的路由状态与喜鹊动效

核对版本为 Magpie `0.1.5631`，源码固定在 `35b630e1`。Vane 可以从事件流判断一条请求到了哪一步，从本机近期路由和账本补齐实际尝试及终态。Magpie 内置路由页也使用喜鹊传递请求和应答，鸟的姿态由该页面自己绘制。[版本源码](https://github.com/yetone/magpie/tree/35b630e1b0302f0ed655501a41a813ea6ef82288) · [数据入口、权限与保留期限](02-Magpie路由数据核对.md)

## Vane 怎样画这六个阶段

在「路由阶段」点「下一步」，可以跟一次 Codex 请求从抵达到答复。首次发往 NewAPI 的尝试返回 429，第二次发往 Krill-1，随后才有首内容与成功终态。选择器里的另三项分别取自其他模拟请求，可以直接跳去比较最终错误、客户端取消、跟踪移出。[打开阶段演示](../../../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/index.html?scene=phases) · [上一版的阶段实录](../../01-附件/02-派生件/Vane-节点随动与状态过渡.webm)

| 收到的阶段 | 在舞台上能看到什么 |
| --- | --- |
| `started` 收到请求 | 已知客户端的玻璃圆环边缘亮起，鸟轻拍翅。右侧保留历史用量，去向仍待定。 |
| `attempt` 发起尝试 | 本次渠道的圆环亮起。跨渠道样例在第二次尝试时轻轻倾翼，亮边从 NewAPI 过渡到 Krill-1。同渠道换席的归档回放保留同一端点，用匿名席位和较小的倾翼区分两步。 |
| `responding` 收到首内容 | 在同一条应答路径上，几束带短尾的薄荷色光沿线前行，亮头附近的底色随之变亮。流光经过喜鹊时被盘面遮住。输出加快时，光束变快、变密，尾迹拉长，网关周围的光团加快绕行，盘内喜鹊的拍翼幅度也增加。速率待测时显示文字并采用中性节奏。 |
| `attempt_done` 本次尝试结束 | 持续流光收起，结束尝试的渠道边缘变为琥珀色。样例列明这一步的 429，后续去向等到新尝试出现再点亮。 |
| `done` 请求结束 | 收翼后维持轻拍，已答复的渠道泛青绿，最终错误泛珊瑚红，取消渐为低饱和灰紫。文字同时写出结果。 |
| `dropped` 单条跟踪移出 | 该渠道边缘退为灰色，尾迹和环境光减弱，状态写明「跟踪已移出 · 结果未知」。整个采集连接断开时，另有最后快照时间和冻结的画面。 |

状态文字即时更新。翼幅、转向、羽光及尾迹以 **760 毫秒**从画面当下的值平滑过渡，途中再点一个阶段会从当帧接续，翼拍保留原来的节奏。圆环颜色与厚度约用 **0.4 秒**过渡。暂停和减少动态时仍可逐步读状态。节点的底光跟着圆心，线旁的颜色随当前弯势移动。光团的转速从当前值平滑变化，换状态时沿着原位置继续绕行。[视觉依据与开源示例](03-原型参考与设计取舍.md)

本原型用一次在途请求演示速率与状态。若接入同一时刻的多条请求，可用各自的路由 ID 和尝试序号驱动各自的支路。中央喜鹊如何在多条请求间选取代表状态，留待真实数据接入后评审。

## 一条应答可以画几束光

右上角的「1 条转发中」报告请求数。同一条线上的几束光表现本次应答的输出节奏，窗口账本继续决定线宽。只有路由进入 `responding` 才点亮实际路径。历史回放使用一枚独立的琥珀色标记，按留存的尝试顺序走。[观看光团和沿线投光](../../01-附件/02-派生件/Vane-光团与路由流光.webm)

在同一请求的同一次尝试上，取两次递增的估算输出量与最近内容时刻，用 `1000 × ΔestTok / ΔcontentAt` 求每秒的估算 Token 数。原型沿用 Desktop 的速度基准，`v = 80 × clamp(估算 tok/s ÷ 52, 0.55, 1.9)`，单位为 CSS 像素/秒。沿当前曲线的弧长推进，长路径需要更多时间才能走完。2、3、4 束和尾迹长度是 Vane 的显示参数。[速率字段与适用条件](02-Magpie路由数据核对.md) · [Desktop 速度和多光点的实现](https://github.com/gzers/opencodex-desktop/blob/34aacff25dee1efded834887246e6261d52d157e/docs/04-项目资料/01-项目支撑资料/01-产品原型/原型/overview-journey.js#L228-L253)

| 当前尝试的估算输出 | 样例线上的速度 | 长路径上的光束 | 每束的尾迹 | 样例光团的目标周期 |
| --- | ---: | ---: | ---: | ---: |
| 低于 40 tok/s，样例约 26 | 44 px/s | 2 束 | 16 px | 24 秒/圈 |
| 40 至低于 78 tok/s，样例约 52 | 80 px/s | 3 束 | 27 px | 12 秒/圈 |
| 78 tok/s 及以上，样例约 104 | 152 px/s | 4 束 | 42 px | 6 秒/圈 |
| 速率待测 | 80 px/s | 中性节奏，最多 3 束 | 27 px | 18 秒/圈 |

两束光相隔半程，增加的两束依次使用四分之一程和四分之三程的位置。每个亮头后有逐渐变小、变淡的尾粒，下一次绕回入口时尾迹从入口开始生长。换档时已经在路上的亮头继续前进，新增或退场的光束和尾迹用 480 毫秒渐变。端点大小决定最小间距，范围为 36 至 52 CSS 像素。路线不足四倍最小间距时最多画两束，不足两倍时保留一束。图上速率始终显示当前估算值或「输出速率待测」。

## 三团背景光怎样跟随输出

三团散焦的色光相隔 120°，在喜鹊周围同向绕行，分别自转并先后涨缩。估算输出为 52 tok/s 时，目标是 12 秒一圈。应答中的转速连续变化，目标周期为 `12 ÷ clamp(估算 tok/s ÷ 52, 0.45, 2)` 秒。光团平滑追随新的角速度，约 1 秒完成九成变速。即使此时又收到新估算，它也从正在显示的位置和转速继续。

在线且处于应答以外的阶段，以及在线查看历史回放时，环境光以 36 秒一圈轻转。应答速率待测时用 18 秒一圈，精确读数的位置显示「输出速率待测」。暂停、切到后台、系统减少动态以及实时连接断开时，光团停在当时的角度。离线时手动回放，历史标记仍按已记录的步骤移动。

## 一条请求有哪些可观测阶段

`/v1/magpie/route-events` 的 `route.phase` 共六个值。`attempt` 是已发出的尝试数，尚未选定时为 0，首次发出为 1。供应商从最新尝试匹配到的候选取得，匹配不到时可以缺省。[事件字段与阶段计算](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L52-L107)

| `route.phase` | 源码何时给出 | 画面可以表达的事实 |
| --- | --- | --- |
| `started` | 已有请求，尚无实际尝试 | 客户端已抵达 Magpie。右侧去向待定。 |
| `attempt` | 最近一次尝试已发出 | 已知供应商时可以接通这条支路，显示「第 N 次尝试」。此时还在等首次内容。 |
| `responding` | 最近一次尝试已经收到首次内容，`ttft_ms > 0` | 这条支路已经开始返回内容。首次内容可能是推理、工具调用或正文，输出速率需另取样。 |
| `attempt_done` | 最近一次尝试结束，整条请求仍在途 | 可以显示该次尝试的状态和耗时。下一次实际尝试出现后，再并入同一条路线。 |
| `done` | 整条请求结束 | `status`、`failed`、`ms` 此时取整条请求的值。传出的 `ttft_ms` 仍取最近一次尝试。成功、失败与取消按下文判读。 |
| `dropped` | 一条尚未结束的路由被移出跟踪集合 | 该条跟踪停止，结果未知。原请求仍可能继续运行，其他请求的实时流也可继续。 |

`phase` 是当前状况，SSE 外层的事件名是 `route`、`heartbeat` 或 `reset`。只有 `route` 携带 `{cursor, kind, active, route}`。`kind` 的七个值分别是 `request_started`、`attempt_started`、`first_content`、`attempt_finished`、`request_finished`、`route_changed`、`request_dropped`。一次更新只取一个 `kind`，同时发生的变化优先报告请求结束、尝试开始、尝试结束、首次内容，其他变更用 `route_changed`。画面应直接采用收到的 `phase`，允许跳过中间帧。`route.time` 沿用请求时间，每次事件不会更新它。[开始事件](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L899-L907) · [阶段、事件优先级与数据包](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L79-L148) · [移出跟踪](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L181-L206) · [SSE 发送](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L299-L353)

## 怎么认出改道、换席和请求结果

| 想说明的事 | 所需证据 |
| --- | --- |
| 跨渠道改道 | 同一请求的相邻实际尝试各自有明确的 `provider`，且两者不同。可取连续事件，也可按本机 trace 的 `tries` 对照当时的 `order`。`fallback` 自第二次尝试起就为真，单独能证明的是再次尝试。 |
| 同渠道换席、同席重试 | 渠道相同且本机记录能确认账号或 Key 身份改变，可标「同渠道换席」。同一席位再次尝试可标「同席重试」。同一账号可能对应多个模型或固定推理强度，模型变化应单独表述。只有事件流时，最多写「同渠道再次尝试」。席位在界面展示为本次请求内的匿名名称。 |
| 成功或最终失败 | 对 `done`，明确的成功状态且 `failed` 未置真可显示成功，`failed=true` 可显示最终错误。一次尝试返回 429、后一次返回 200，是一条最终成功的请求。账本的 `handed_on=true` 行只归属那次交接和实耗，同一 `route_id` 的终态行计一次请求。 |
| 客户端取消 | 完整 trace 查 `canceled`。账本认 `499` 且 `err_type=agent_canceled` 或约定取消消息。固定版本的简化事件中，`done` 同时满足 `status=499` 且 `failed` 未置真也可判作取消。Magpie 自己停止等待同样可能记 499，此时仍为失败。终态字段不足时标「已结束 · 结果待补」。 |
| 尝试详情已过期 | 仍可展示账本确认的终态。仅有 `tries > 1` 可知有多次尝试，保留下来的 `handed_on` 行可证实各自的供应商。过程不全时标「尝试过程未留存」。只有已实际发出的 `tries` 可连成轨迹，`order` 是候选顺序，`left` 是被排除的候选。 |

事件 `id` 是路由 ID 的 base36 字符串，账本的 `route_id` 和完整 trace 的 `id` 为整数。关联时统一表示，在同一网关实例内比对。当次尝试的实际身份可从 `tries[].id/model` 与候选匹配，账号标识、Key 指纹和原始错误在宿主侧处理。[路由与终态字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L129-L163) · [候选身份](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L350-L366) · [原生页的尝试匹配](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L2895-L2908) · [账本路由 ID 与身份](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L29-L44) · [取消和失败](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/ledger.go#L48-L85) · [交接行与计数](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L1058-L1081)

完整 trace 还有名称相同、含义独立的 `Route.phase`。确认 `queue` 可说明正在网关排队，确认 `redact` 可说明正在做隐私脱敏。这两种情况在尚未发起尝试时，对外事件都显示 `started`。同理，`route-events` 单独只能说明已经收到首次内容。要展示约多少 Token/s，需在同一路由、同次尝试上取得两次有效的本机累计 `estTok` 和最近内容时刻 `contentAt`。只有心跳、TTFT 或总耗时时保留「速率待测」。[原生等待文案](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L1097-L1106) · [首内容与正文计时](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L550-L562) · [实时估算字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L183-L188) · [排除保活并计算估算量](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/live.go#L65-L94)

## Magpie 自带的鸟因什么而动

| 场合 | 原生行为及插件可参考的线索 |
| --- | --- |
| 路由页送请求 | 送请求的喜鹊以肩为支点振翅，嘴边携带光点。尚未选席时先飞到网关等待。有了实际尝试后飞向对应席位，放下光点、离开，光点留在那里等此次尝试结束。[绘制与减少动态](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6254-L6287) · [抵达与等待](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6327-L6375) |
| 路由页送回答或交接 | 成功尝试等整条请求结束后，由应答鸟沿路径返回客户端。终局错误也有返回方向。可继续尝试的失败则先退回网关，再送下一次实际尝试。飞行朝向随路径翻转，俯仰限于 ±24°。减少动态时鸟在光点位置淡入、淡出。[成功送回](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6379-L6394) · [失败与交接](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6396-L6427) · [朝向与倾角](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6628-L6646) |
| 窗口、托盘和加载页面 | 窗口初开、指针移到品牌标志、页面恢复可见会触发页眉拍翅。macOS 菜单栏图标点击和 Dock 重开窗口也会播放约 0.9 秒的翅、尾、身体动作。另有小鸟在仍然可见的加载骨架间跳动。这些信号来自界面交互和加载进度，无法用来推算请求数。[页眉动作](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/app.js#L23624-L23634) · [恢复可见](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/app.js#L24234-L24237) · [托盘点击](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/app.go#L742-L755) · [Dock 重开](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/app.go#L532-L539) · [动作时长](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/flapkeys.go#L10-L29) · [加载鸟触发条件](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/app.js#L8773-L8787) |

第三方静态插件页的桥只提供 `providers:list`、`usage:day`、`usage:summary`，其 iframe 的 `connect-src` 为 `none`。路由页的鸟姿和桌面图标的动作均没有对应的插件读取项。Vane 若要响应请求，应由本机插件服务取得上述事件或 trace，挑选所需字段传给自己的页面。完整 trace 限本机，受预算、模型或账号限制的 Key 不能读取。远端共享的事件流仍只给筛选过的路由字段。[插件页面读取项](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage.go#L641-L685) · [iframe 网络策略](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage.go#L248-L272) · [本机路由读取范围](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L1073-L1094) · [外部事件读取范围](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L18-L41)

## 观看模式与动效取舍

- **实时与断开。** 快照提供当前受跟踪的 `active` 和 `routes`，随后每条 `route` 事件带变更后的 `active`。空闲时约 15 秒一次 `heartbeat` 只用于保活。断流冻结最后可信画面并标时间，不能把仍在途的每一条判作失败。网关只保留最近 512 次变更，游标失效时初次握手返回 HTTP 409，已建立的流发送 `reset`。重取快照后，以新集合恢复。[快照与读取权限](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L222-L258) · [恢复处理](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L299-L351)
- **空闲与空窗口。** 「此刻无在途」源于有效快照或最新事件中的 `active=0`。「过去 6/24 小时无请求」源于对应时间窗账本聚合。当前没有采集连接、历史窗口尚未读完，都不能代作零值。可让中央鸟维持轻缓姿态，以线路和文字承载已证实的流量。[快照定义](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L230-L251) · [窗口与计数口径](02-Magpie路由数据核对.md)
- **选中、回放、暂停与减少动态。** 这些是观看者的操作。Magpie 原生回放按已完成请求及尝试的留存时间播放，超过 1.8 秒的停顿会压缩。页面从后台恢复时，只重演少量仍在途的请求。Vane 可用文字标出「回放」，用静态姿态和路径标记保留每次尝试的意思。画中鸟或光点的数量不宜用于并发计数。[原生回放](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6455-L6469) · [恢复可见时的行为](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/assets/plugins/routing/client.js#L6648-L6666)
- **动效可以合并。** 请求抵达与等待首次内容可共用轻缓拍翅，以已亮起的客户端和供应商区分进度。首次内容后可强化持续飞行，以有依据的速率驱动光点。交接和最终结果适合只提示一次，并保留文字。单条路由被移出与整个连接断开，应分别标出影响范围。
