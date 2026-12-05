---
id: EVD-EMP-20261205-01
kind: EVD
supports: DMD-EMP-20261205-01
---

# Vane 第一版技术验证

2026 年 12 月 5 日在 macOS 本机验证了 Magpie `0.1.5631` 的插件供数路径。现用网关提供只读账本和近期轨迹。并发、改道、同渠道换席与流式应答由独立的官方 Magpie 进程和本机模拟供应商复现。冻结原型使用模拟数据，Vane 正式插件仍处于骨架阶段。[第一版功能清单及验收点](../../../../01-需求管理/DMD-EMP-20261205-01-Vane第一版功能清单.md) · [对应 Magpie 源码](https://github.com/yetone/magpie/tree/35b630e1b0302f0ed655501a41a813ea6ef82288)

## 插件页面可以怎样取数

在隔离配置中注册最小页面插件，从 Magpie Web 的真实侧栏打开它。引导页等待 `window.magpie.ready`，通过 `window.magpie.service` 进入 Bun `1.4.5` 运行的插件服务。服务在本机读取 `route-events/snapshot` 与 `usage/requests`，页面只得到所需计数。[页面服务验证脚本](check_page_service.py) · [Magpie 页面声明](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/plugin/page.go) · [Web 页面服务转发](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pageservice.go)

| 一条合成请求的三个时刻 | 网关在途 | 账本行数 `total` | 归档请求 `calls` |
| --- | ---: | ---: | ---: |
| 发出前 | 0 | 0 | 0 |
| 上游已收到、尚未应答 | 1 | 0 | 0 |
| 应答已完成 | 0 | 1 | 1 |

Chromium 和 WebKit 各用两种方式复核了这三个时刻。逐次打开时，六次侧栏打开共触发十二次网关读取，全部返回 HTTP 200。保持页面打开时，每个浏览器只点击一次侧栏，三个时刻的 iframe 和文档对象相同，额外导航次数均为零。页面每次读取完成后等待 250 毫秒再取数。本次 Chromium 发出四次成功读取，WebKit 三次。这验证了常驻页面轮询的可行性。下面的路由实验独立验证网关 SSE，成品的页面推送和采样频率仍待联调。

在 macOS `27.2.1` 的原生 WKWebView 中，固定版本的官方 `pagebridge.js` 能在 `wails://localhost` 沙箱内完成握手并加载脚本和样式。合成父窗口返回空 `magpie.service` 后，引导页转到已知的本机插件端口。该服务的 `/ui` 和 `/counts` 各收到一次请求，后者观察到沙箱来源 `null`。此实验使用独立 WKWebView 和临时 HTTP 服务。正式包的安装、真实 Magpie 桌面侧栏握手及启停仍待联调。[原生 WKWebView 复测脚本](check_wkwebview.py) · [上游对应的 Wails 窗口用例](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage_webkit_darwin_test.go#L16-L31)

此版本的静态页可直接读取 `usage:summary`、`usage:day`、`providers:list`，iframe 的内容安全策略限制页面直接联网。第一版由插件服务给页面提供窗口汇总、端点对用量、在途请求和单条请求的脱敏详情。候选席位转成匿名序号，上下文保留分类及计量口径，账号标识、原始正文和本地文件路径留在宿主。[页面读取白名单](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/plugin/page.go#L98-L100) · [宿主的页面策略](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pluginpage.go#L248-L272)

## 归档窗口与整窗指标 · B01–B03、B08

上海时间 19:47 读取本机 `GET /v1/magpie/usage/requests`，统一带 `via=through&computer=this`。近 1、6、24 小时、今天、近 7 天、近 30 天、全部和自定日期均收到有效数据。昨天按自然日的起止日期查询。12 月 3 日、4 日分别查询再相加，与合并区间的行数、终态、用量和有效计时一致。一个有效空窗返回 0 行，无分母的成功率及无计时样本的 P50 均应显示 `—`。[账本复核脚本](check_usage.py) · [接口及分页语义](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/usage_api.go#L64-L105)

| 12 月 4 日固定窗口 | 本机结果 | 对看板的含义 |
| --- | ---: | --- |
| 完整明细 | 5 页，2,317 行 | 每页最多 500 行，按固定窗口复算后和宿主总量核对。 |
| 终态 | 2,312 次 | 2,176 次应答、71 次最终错误、65 次取消。另有 5 条 `handed_on` 交接行。 |
| 成功率 | 96.84% | `2,176 ÷ (2,176 + 71)`。取消单列。 |
| 非缓存 Token | 11,651,432 | 输入 10,454,185 加输出 1,197,247。另有缓存读 325,945,740。 |
| 首内容 P50 | 5,021.5 ms | 对 2,176 个有效应答的 `ttft_ms` 求中位数。整窗返回的 `ttft_ms` 是总和。 |

`limit=1` 已随响应返回整窗 `calls/errors/canceled/input/output`，首屏可先给出归档请求、非缓存 Token 和成功率。20:20 重取同一固定日，24 个小时的汇总与整窗合计一致。逐行把客户端和渠道配对得到 3 组，非缓存 Token 和终态数加总均对齐。再用宿主的客户端和渠道联合筛选核对用量最大的一组，结果也一致。精确 P50 与一次求出所有配对的线宽采用完整明细，失败尝试的实耗归该次尝试的渠道。[账本分时及维度](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usageapi/usageapi.go#L343-L364) · [归档统计](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usage/usage.go#L1021-L1044)

采样日 2,317 行都有两端和路由标识，2,176 行有正数用量证据。其余行的零字段无法单独证明实际消耗为零。请求数与终态分母可直接采用宿主合计。用量应说明已知覆盖，缺失计量单列。分页过程中窗口或总量改变时，保留上一次读全的结果或标注部分覆盖，按新窗口重新对齐。

从 `cursor=start` 续读能取得带 `id/seq` 的下一行，从 `cursor=now` 读取当时无新行。增量接口走独立的游标逻辑，按所选窗口纳入或移出记录要依据行时间。协议支持 `deleted`，本轮未观察到删除样本。[增量账本](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/usageapi/feed.go)

## 请求往返、并发和速率 · B04、B05、B08、B10

在独立网关启动两个虚拟上游。同一会话的两条请求同时发出，各自在 A 得到 429，由 B 接手返回 200。快照在途数为 `0 → 2 → 0`。两条请求 ID 不同，共收到 14 条 SSE 事件。按 ID 分开后，每条都是 `started → attempt → attempt_done → attempt → responding → attempt_done → done`。第二次尝试带 `fallback`，首次内容带有效 `ttft_ms`。事件 ID 按 base36 转为整数后，各自找到了本次网关 trace 的两次尝试。[隔离路由验证脚本](check_routes.py) · [路由事件定义](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go)

`started` 点亮客户端到网关，`attempt` 点亮已选渠道，`responding` 开始朝原客户端画回传。每条轨迹按网关实例、请求 ID 和尝试序号分开处理。`attempt_done` 结束当前尝试，随后可能出现另一次尝试。`done` 结束整个请求。`dropped` 表示跟踪移出，终态仍未知。有效游标恢复时能读到下一条事件，无效游标收到 HTTP 409 `snapshot_required`，此时应以新快照重建在途集合。

另用一个渠道、两把临时 Key 和一条请求验证同渠道换席。第一把得到 429，第二把应答 200。SSE 展现同一渠道的两次尝试，第二次带 `fallback`。本机 trace 的 `tries` 可以对应到 `order` 中两个不同席位，账本同一路由有两个不同的 `providerKeyId`。两行其中一行是交接，合计一个归档请求、零个最终错误。看板只显示「Key 1」「Key 2」。只有 SSE 时可显示「同渠道第 2 次尝试」，要说「换席」需有不同席位的证据。[同渠道换席复测脚本](check_seats.py)

一次上传较慢的普通请求复现了第六种阶段 `dropped`。临时路由收到 `started → dropped`，正式路由用另一个 ID 收到 `started → attempt → responding → attempt_done → done`，结果为 200。上游只收到一次请求，最终账本也只有一次成功和零个错误。两条事件本身没有给出彼此的关联键。看板撤下临时 ID 对应的活动光束，正式请求按自己的 ID 归档。[跟踪移出复测脚本](check_dropped.py) · [宿主的临时路由](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/unrouted.go#L794-L830)

SSE 可以驱动阶段和方向。实时速度所需的 `estTok`、`contentAt` 来自本机 trace。冷启动时同一请求的内容时间和字节两次向前，估算量仍缺失或为零，此时显示「输出速率待测」。同一供应商和模型积累三次带用量的成功合成应答后，两条在途尝试的估算输出各增加 15、45 Token，得到约 **39、116 tok/s**。这两次数值随实测时间变化。开发时只对同一网关、同一请求和同一次尝试计算 `1000 × ΔestTok / ΔcontentAt`，两个增量必须为正。改道、断连重同步或网关重启后重新建样。原型右栏的 26 / 52 / 104 档只用于比较动效。[估速的宿主条件](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/live_rates.go) · [在途观测字段](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go#L183-L188)

## 可查详情及缺失态 · B03、B05–B07

上海时间 19:52 对本机保留的 60 条轨迹做了字段覆盖统计，其中 56 条已结束，60 条各有一次实际尝试。脚本只写出计数。下列分母为本次快照，供应商、时间段和留存情况都会改变覆盖率。[轨迹字段复核脚本](check_trace.py) · [宿主轨迹结构](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/trace.go)

20:22 另取 60 条近期请求核对渠道归属。用每次尝试的 `(id, model)` 查该请求候选席位的 `provider`，60 次实际尝试全部匹配。本次没有包含两次尝试的请求，因而这份快照无法估算改道率。上文两项隔离实验分别验证了跨渠道和同渠道的识别条件。[宿主如何匹配尝试与席位](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/route_events.go#L72-L105)

| 详情 | 观察结果 | 展示条件 |
| --- | --- | --- |
| 候选与尝试 | 60/60 有 `order` 与 `tries`，全为单候选。没有非空的排除列表或亲和理由。 | 按本条请求的实际字段解释选择。跨渠道改道和同渠道换席已另用隔离网关验证。 |
| 模型回报 | 尝试级 `wire` 和 `served` 各 56/60，路由级回报模型 54/60，23/60 有显式 `swapped`。 | 分别标明客户端请求、发往上游和厂商回报的模型。模型回报差异单列，改道次数取自实际尝试。 |
| 首内容与耗时 | 56/60 有首内容，13/60 有首正文，33/60 次尝试有网络分段，其中 30 次复用连接。 | 分别判断每个阶段。只有总耗时就显示总耗时，首正文、DNS 等阶段有观测才展开。 |
| 上下文 | 60/60 有 `tokens/window/parts`，54/60 的 `counted` 为真。样本中七类分项之和等于总量。 | 总量注明已计数或估算，分类始终标估算。容量未知时省略占比，条目名称只用可公开的分类或脱敏描述。 |
| 可回放范围 | 同一网关取近 24 小时账本最近 100 行，其中 56 个不同路由能与快照关联。12 月 4 日最新 100 行中为 0。 | 「全部」仍能给出完整账本指标。匹配到已留存的终态和尝试时提供顺序回放。只有账本时展示可证实的结果与用量。 |

### 原生路由页如何查看昨天的请求

桌面路由页和已登录的 Magpie Web 共用管理接口。按日列表读 `GET /api/gateway/history?day=YYYY-MM-DD`，按十进制 ID 读单条详情用 `GET /api/gateway/route?id=…&day=…`。固定版的日列表最多返回最近 2,000 条，`cut` 标出截断。日档另受宿主的时间和空间留存约束。[管理侧单条读取](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/trace.go#L568-L591) · [日列表响应](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/trace.go#L651-L665) · [日档留存](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gateway/history.go#L33-L47)

在独立官方 Web 管理实例里预放两条合成日档，日期为 12 月 4 日，近期 trace 为空。管理页匿名读取返回 401，使用本实验临时登录态后，按日和逐条读取都返回 200。两条均保留了尝试，只有一条保留上下文分类摘要。未归档的提示词正文和不存在的旧 ID 均返回 404。在同一环境的网关端口请求 `/api/gateway/history` 和 `/v1/magpie/history` 均返回 404，插件页面桥也没有按日读取轨迹的方法。Vane 第一版以本机网关和现有轨迹为数据源，管理端登录态留在宿主。旧日仍有账本但缺少可见尝试时，详情给出终态和用量并收起回放。[隔离管理实验](check_trace.py) · [插件页面服务的请求头转发](https://github.com/yetone/magpie/blob/35b630e1b0302f0ed655501a41a813ea6ef82288/internal/gui/pageservice.go#L151-L176)

## 前端实测与正式接入顺序

冻结原型 `3fe8a09` 在 Chromium 和 WebKit 分别通过 13 组主要检查，均无页面脚本错误。覆盖默认及自定窗口、模型与上下文、改道回放、同渠道换席、字段缺失、断连、空窗和右栏并发调速。在 1366 × 768、540 × 960、390 × 844 下，总图和打开改道详情时均无整页滚动，四项指标及详情操作在视口内且可命中。[原型走查脚本](check_board.cjs)

系统「减少动态」单独测了首次加载和运行中切换。两种引擎首次加载均正确。WebKit 27.2 运行中双向切换通过。无头 Chromium 156 在正常动效下启用「减少动态」时，两次都收到了媒体偏好改变事件，但在 1.8 秒观察期后动画仍开、按钮仍显示「暂停动效」。重新载入后生效，从减少动态切回普通动效也正常。脚本遇到这项偏差会返回非零退出码。该项列入正式插件桌面联调验收。

1. 将 `board.html` 的产品画布接入 `plugins/page-vane`。用正式包从 Magpie 桌面侧栏打开，串起已经分别验通的页面桥、服务寻址和持续取数。验收页面隐藏、关闭再打开时的数据恢复。
2. 先接整窗汇总，再接明细分页、在途快照和增量事件。用同一网关实例的请求驱动图、列表与详情，核对重试、换席、缺计量、轨迹过期，以及取数途中网关重启或窗口改变。
3. 在 9∶16 副屏上用持续并发数据核对帧率、耗电和后台暂停恢复，记录所用设备、活跃链路数和观察时长。材料中的两路并发实测及三路原型演示各有明确范围，尚无长时间负载结论。

## 副屏原型性能抽测

2026 年 12 月 5 日，在 Apple M5 Pro、64 GiB、macOS 27.2.1 上，以本机 HTTP 打开治理提交 `6a1e215` 的 `board.html`。无头 WebKit 27.2 与 Chromium 156 分开运行，DPR 为 1。各场景新开页面，以 52 tok/s 固定每路回传的视觉速率，预热 1 秒、采样 4 秒；第一轮按表顺序，第二轮反向执行。每格依次为两轮读数。[复测脚本](check_frame_pacing.cjs)

| 视口与场景 | WebKit 回调/秒 | P95 间隔（ms） | >25 ms（%） | Chromium 回调/秒 | P95 间隔（ms） | >25 ms（%） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1366 × 768，一路回传 | 82.3 / 78.2 | 14 / 16 | 0.3 / 0 | 60 / 60 | 16.7 / 16.7 | 0 / 0 |
| 1080 × 1920，一路回传 | 68.5 / 66.3 | 15 / 17 | 0 / 0 | 60 / 60 | 16.8 / 16.7 | 0 / 0 |
| 1080 × 1920，一路发出、两路回传 | 65.5 / 64 | 17 / 19 | 0 / 0 | 60 / 60 | 16.7 / 16.7 | 0 / 0 |
| 1080 × 1920，三路场景手动暂停 | 165 / 165 | 7 / 7 | 0 / 0 | 60 / 60 | 16.7 / 16.7 | 0 / 0 |

回调间隔来自页面的 `requestAnimationFrame`。以 60 Hz 屏幕为例，一个刷新周期约 16.7 ms。实际呈现帧率还取决于 GPU 合成、宿主窗口和显示器。暂停场景中的回调由探针发起，四次采样均观察到首个节点镜片重绘 0 次。此项只覆盖这一镜片；整页 CPU、GPU、内存增长和功耗需要独立测量。

**渲染成本。** 背景纹理按主题缓存，动态光场的长边上限为 900 像素，能控制竖屏放大时的像素成本。活动帧仍要绘制整面光场，六个端点与喜鹊各从中采样五层，一帧合计 35 次镜片画布采样。并发链路共用支路时，曲线弧长每帧只算一次；各条回传的光簇、粒子与拖尾仍要分别更新。若真机超出帧预算，可先分别测量背景、镜片、流光三部分的耗时，再试调背景分辨率。节点、连线和镜缘反光继续共用每帧的位置，避免重新引入跳动。[镜片与光场](../../03-设计与架构/01-产品原型/Vane/lens.js) · [路径及光簇更新](../../03-设计与架构/01-产品原型/Vane/board.js)

**接入真实数据。** 首屏可用单行查询返回的整窗汇总先呈现计数；精确 P50 和各路径线宽需要明细。固定日已有 2,317 行、5 页。建议按窗口缓存结果，切换窗口时停止过期分页，实时更新消费增量事件。正式侧栏联调时分别测冷开「全部」的首屏与明细就绪时间，以及常开 30 分钟的 CPU、GPU、内存趋势和能耗；用相同亮度、刷新率对照单路、持续并发、手动暂停及隐藏恢复。

## 复跑

在本文件所在目录执行。账本与轨迹检查使用 Python 3.9 或以上版本和当前本机网关，`--day` 选一个已结束的本地自然日，`--port` 默认 3425。实时快照和样本数量会变化。隔离网关实验使用 macOS、上述版本的 Magpie 和临时配置，所有合成模型请求都发往本机模拟供应商。页面服务实验还需本机 Bun 和装有 Chromium、WebKit 的 Playwright。

```sh
python3 check_usage.py --day 2026-12-04
python3 check_trace.py --day 2026-12-04
python3 -B check_trace.py --management-fixture --day 2026-12-04
python3 check_routes.py
python3 -B check_seats.py
python3 -B check_dropped.py
python3 check_page_service.py --bun "$VANE_BUN" --playwright "$PLAYWRIGHT_MODULE"
python3 check_page_service.py --continuous --bun "$VANE_BUN" --playwright "$PLAYWRIGHT_MODULE"
```

`VANE_BUN` 指向本机 Bun 可执行文件，`PLAYWRIGHT_MODULE` 指向已安装的 `playwright-core` 模块。原生 WKWebView 实验需要 Xcode Command Line Tools。`python3 check_wkwebview.py` 获取固定修订的官方桥接文件，已有该文件时可离线执行 `python3 check_wkwebview.py --bridge /path/to/pagebridge.js`。两种方式都校验 SHA-256。

复测当前 Vane 样稿时，在一个终端启动静态服务，在另一个终端执行浏览器检查。以下相对路径指向本工作树的第一版原型。

```sh
python3 -m http.server 53843 --bind 127.0.0.1 --directory '../../03-设计与架构/01-产品原型/Vane'
```

```sh
node check_board.cjs chromium http://127.0.0.1:53843/
node check_board.cjs webkit http://127.0.0.1:53843/
node check_frame_pacing.cjs webkit http://127.0.0.1:53843/
node check_frame_pacing.cjs chromium http://127.0.0.1:53843/
```

本记录随第一版需求保留。宿主版本、页面服务协议或回传计量方式改变时，以相同实验重新核验，并将差异记入新版本的验证记录。
