---
id: COL-EMP-20261204-01
kind: COL
---

# Vane · 请求流向看板

Magpie 中文侧栏显示「概览」，英文显示 Vane。

Vane 想回答一个问题：我从客户端发起的请求，经过 Magpie，最后去了哪里？本包用于一起确定在一屏里怎样回答它。

2026 年 12 月 5 日确定水镜原型 `3fe8a09` 为 Vane 第一版。B01–B10 的采用范围与验收点已写入需求；正式插件 `plugins/page-vane/` 待接入。源码、实机账本和隔离宿主实验的结果可从技术验证记录复查。

- [第一版功能清单与验收点](../../../../01-需求管理/DMD-EMP-20261205-01-Vane第一版功能清单.md)
- [第一版技术验证与复测脚本](../../../02-项目支撑资料/技术验证/EVD-EMP-20261205-01-Vane第一版宿主验证/README.md)

- [打开右栏评审](../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/index.html) · [独立看板](../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/board.html) · [面板与回传速率](03-迭代资料/2026-12-05/10-原型面板与速率演示.md)
- [双向流光与并发链路 · 全屏玻璃、共用渠道与三路实录](03-迭代资料/2026-12-05/09-双向流光与并发链路.md)
- [时间筛选与路由功能复核 · 全部留存、模型回报、上下文与账号](03-迭代资料/2026-12-05/08-时间筛选与路由功能复核.md)
- [Magpie 插件能读到什么 · 原生路由页与本机样本](03-迭代资料/2026-12-05/07-插件数据与原生路由页对照.md)
- [竖屏详情原位切换 · 一屏展开与收起实录](03-迭代资料/2026-12-05/06-竖屏详情原位切换.md)
- [详情点选与返回 · 交互实录及竖屏样稿](03-迭代资料/2026-12-05/05-详情点选与返回.md)
- [整屏水镜与信息区](03-迭代资料/2026-12-05/04-整屏水镜与信息区.md)
- [喜鹊羽色、改道接光与局部实录](03-迭代资料/2026-12-05/03-喜鹊羽色与改道接光.md)
- [光效层次与反光连续性](03-迭代资料/2026-12-05/02-光效层次与反光连续性.md)
- [水镜材质样稿](../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/index.html?design=lens&scene=normal) · [提案与本轮走查](03-迭代资料/2026-12-05/01-水镜材质提案.md)
- [旋转光团版完整归档](01-附件/02-派生件/Vane-旋转光团-cb831ad.zip) · [打开光团版对照](../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/board.html?design=classic)
- [试走一次从 429 改道到应答的请求](../../../02-项目支撑资料/03-设计与架构/01-产品原型/Vane/index.html?scene=phases)
- [Magpie 六个真实阶段与 Vane 对应的动效](03-迭代资料/2026-12-04/05-Magpie状态与动效.md)
- [12 月 4 日功能讨论稿与走查顺序](03-迭代资料/2026-12-04/04-功能清单.md)
- [12 月 4 日评审与历史原稿](03-迭代资料/2026-12-04/README.md)
- [功能、数据与效果提案](03-迭代资料/2026-12-04/01-功能与视觉效果讨论.md)
- [输入材料及字节校验清单](manifest.json)

## 旋转光团版留档

默认看左下 OpenCode 到右侧 NewAPI 的一条模拟应答。启动输出后，网关背后的三团柔光随速率加快绕行，亮头经过时，它旁边的底色也会亮起。端口和网关采用同一种较厚的圆环，曲线和节点的颜色一起映在背景上。横屏与竖屏均可在一屏内从左读到右。评审附件取自可编辑原型 `cb831adca777`。

- [横屏实图](01-附件/02-派生件/Vane-光团横屏.png) · [9∶16 竖屏实图](01-附件/02-派生件/Vane-光团竖屏.png) · [光团与路由流光实录](01-附件/02-派生件/Vane-光团与路由流光.webm)
- [开源示例、旧 Desktop 参考与设计取舍](03-迭代资料/2026-12-04/03-原型参考与设计取舍.md) · [前一轮竖屏反馈截图](01-附件/01-原件/codex-clipboard-c7efaa96-fd56-428a-b99a-1d663329ba9d.png)

## 图稿来源

两张 PNG 来自本机 `/Users/ezio/WorkSpace/Code/tools/opencodex-desktop` 的 Git 提交 `32b0483e33fef37370bc13d9c0807edb151c9eb5`，源目录为 `.adg/evidence/COL-LOCAL-20261016-01/panorama-desktop-hero-20261101/`。文件保留原名与原始字节。该目录中的 `concept.html` 可用于追溯模型、布局和图例。图中的品牌、数值和动效说明均属于旧项目的概念稿。

收件编号和「派生来源」记录的是制作当时的路径与摘要。旧截图、录像及冻结源码保留当时的名称「百川」。可编辑原型保存在项目支撑资料，第一版的采用范围与验收条件以本页链接的正式需求为准。

## 收件 EMP-baichuan-magpie-routing-screen-20261204

用户提供的 Magpie「路由」页面截图，作为单 Key 请求的路由解释、计数与分段耗时的设计参考。

接收／形成日：2026-12-04；敏感级别：internal。

- [codex-clipboard-5eb53dbe-91c7-4748-bd54-7db778595c29.png](01-附件/01-原件/codex-clipboard-5eb53dbe-91c7-4748-bd54-7db778595c29.png)；SHA-256：c29ba73a29daffa3e75f87d1cf7f0f9bb0892ecf5b3b6f7258daf9a21990adfb。

## 收件 EMP-baichuan-flow-review-20261204

12 月 4 日 Vane 交互原型的桌面走查截图。Chromium 以本地文件打开跨渠道改道样例，展示统计窗口、候选顺序、两次尝试与计时。

接收／形成日：2026-12-04；敏感级别：internal。

- [Vane-跨渠道改道.png](01-附件/02-派生件/Vane-跨渠道改道.png)；SHA-256：94c5b38ac9b48f6a04be2128b2ba4e500f264aed98e32df9803b717b638340a4。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：dce294cd04f79b438517715d739a3ee5940461cbb4b0db61225659a3733a6173。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：6d0333a8819951f22eee9eb0d59706958e436a1a343fa32678fd7e0f15310176。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：59278a928ebd1c55b0e5cb85b4f3305f11cfb76fbaa44ec12d479ca013f54898。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。

## 收件 EMP-baichuan-stage-flight-20261205

Vane 同台评审稿的浏览器渲染。全图与改道截图由 Chromium 在 1180 像素宽下以本地 HTML 生成，动图从同一页面的飞行与活动路径取帧。可编辑原型版本为 8c0d73efe0ef。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-全图.png](01-附件/02-派生件/Vane-全图.png)；SHA-256：e6510d929518f62a049286c45758366792c79807e3c3c20af7563f151d4e2508。
- [Vane-同台改道.png](01-附件/02-派生件/Vane-同台改道.png)；SHA-256：77b1c47397acbf32a945aee950863ca653aa309aea71c40d8253f1aca0114bbe。
- [Vane-喜鹊飞行与实时流向.webp](01-附件/02-派生件/Vane-喜鹊飞行与实时流向.webp)；SHA-256：bb6974d35c22100ff56c88eb115c27687776e09f1aa9e443da2fed20c23cf9d2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：3443035d20a037743bbedf0763cd11ff93815e7a56739ff47e0abc6ffde730bc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：947b2832c86d1ce0dda84d04350c92b52cbfa1ca1113853645a88e13e42c8790。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/flight.css；SHA-256：ecfaad4a0215d7401d74e47ee8008c5fdaedb8527d44ec8fd2a9c2d96c32d5ac。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/claudecode-color.svg；SHA-256：670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/codex-color.svg；SHA-256：4a2f43ce46b5b6e3722c95088f88d26ef91e6a8c2e598e70642a1c54367386e4。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/krill.svg；SHA-256：6700e451bbf80fa3a41278f0fb5e31d837249219bf21e2421ef03d81da8f2b02。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/newapi-color.svg；SHA-256：b54496a735b49c4e5d7d1b5f00be9f33e0e4ef3f04a7c4c167dc9209dcae334b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/opencode.svg；SHA-256：7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/prism.svg；SHA-256：8e6de6fba80c58b3860e28055a4255b0bc068c0000ce89f2c74ae22c385a4c88。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/shared.svg；SHA-256：bc0ebf49e9566f3d95ddbe5ae792c49fbee415a89e463d6d998b413780632fdc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/unidentified.svg；SHA-256：26381b30471d016c833eb156a6dec4ce50b04c1b2fd91ee5b699a5fa217b7791。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：dabd3c5946f5887ced6c3f0987e0b6306ebeeb6ce9964f4c7456001e3066f3e6。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/nodes.css；SHA-256：3aca73beee81234457a416086b4c379a9110772b1ead0b3b0e696681f1c3d89d。

## 收件 EMP-baichuan-one-screen-feedback-20261205

本轮提供的竖屏中间稿截图。图中入口和渠道上下排列、图标没有外圈，作为调整为横向一屏布局前的对照。

接收／形成日：2026-12-05；敏感级别：internal。

- [codex-clipboard-c7efaa96-fd56-428a-b99a-1d663329ba9d.png](01-附件/01-原件/codex-clipboard-c7efaa96-fd56-428a-b99a-1d663329ba9d.png)；SHA-256：ba6cc201c4f39e6f341d38979a3a65695d208cb5da1815c463838921ecc94f87。

## 收件 EMP-baichuan-one-screen-stage-20261205

本地评审原型 8a4d6b75131a 的浏览器画面。横屏总图为 1706 × 1117，竖屏总图为 1080 × 1920。720 × 1280 的实录按实际时间录制，完整呈现喜鹊翼拍、节点弧光与输出约值变化。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-横屏总图.png](01-附件/02-派生件/Vane-横屏总图.png)；SHA-256：bf1ca1757a17f8ca7353f2759a4b059a9e9cbc738884625e12090b1d8f62fd4f。
- [Vane-竖屏总图.png](01-附件/02-派生件/Vane-竖屏总图.png)；SHA-256：eb1b1a77be60df0fd6dfce855f5bbd60157d36dd120d81d5dd740d36eaf18ca2。
- [Vane-透射与光点实录.webm](01-附件/02-派生件/Vane-透射与光点实录.webm)；SHA-256：46125da8fdf96b7922b5383c142f6515984593b5a99291670791176a90d5010c。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/atmosphere.css；SHA-256：bf820138635cbf4c360a910d4d6485fd91a0166de2a085f8e30699d4bd919bb8。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：c5a8de66cd94f720907ed8b67789dba20005d95d40c63d09f7ed71c58f2104f5。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：de5665ee230f545e140f38a9afb1dbc20005585d931d731833b82e0b079dc85b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/currents.css；SHA-256：900abb15d1f67c80e6a31e4fd9c6fc359a85f5eb2aa9a4e2ad94edbe47567355。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/flight.css；SHA-256：ecfaad4a0215d7401d74e47ee8008c5fdaedb8527d44ec8fd2a9c2d96c32d5ac。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/claudecode-color.svg；SHA-256：670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/codex-cloud.svg；SHA-256：9d540a127ffb7676e2829592143b82ed4a8888bb2fd74e2bd0a2a82f83572f48。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/krill.svg；SHA-256：6700e451bbf80fa3a41278f0fb5e31d837249219bf21e2421ef03d81da8f2b02。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/newapi-color.svg；SHA-256：b54496a735b49c4e5d7d1b5f00be9f33e0e4ef3f04a7c4c167dc9209dcae334b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/opencode.svg；SHA-256：7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/prism.svg；SHA-256：8e6de6fba80c58b3860e28055a4255b0bc068c0000ce89f2c74ae22c385a4c88。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/shared.svg；SHA-256：bc0ebf49e9566f3d95ddbe5ae792c49fbee415a89e463d6d998b413780632fdc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/unidentified.svg；SHA-256：09913ec067c61b972bb2bde94e5b3bc3e5030b40725d3340d7ccaad147b18f15。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：40a038ddf9bd82fcfbbbf55bbc094cf30c9b4fa7705cb5adc5df27aace6078cf。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/nodes.css；SHA-256：37be0f99b9e6ba73661a7752230542205b07cef0b059cb1975e32a54c9cefde7。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/stage.css；SHA-256：e6f98990274f4babde6154e9993149580735587d3f8806f6d47d901c21522c08。

## 收件 EMP-baichuan-motion-states-20261205

Vane 模拟原型 33032cbfd950 的浏览器实录。横屏总图 1706 × 1117，竖屏总图 1080 × 1920。1280 × 800 录屏长 18.76 秒，展示整节点随动及一次从 429 改道到应答的路由。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-联动横屏.png](01-附件/02-派生件/Vane-联动横屏.png)；SHA-256：9c0f9851a72cd7bfa23d23ca87a6e507aa1e2cabe695e3ff16b7a8a8ec7e8e43。
- [Vane-联动竖屏.png](01-附件/02-派生件/Vane-联动竖屏.png)；SHA-256：84258d4aae869f9838adef87b494471612b0ef49d7bf2072115a8b4f28c275f4。
- [Vane-节点随动与状态过渡.webm](01-附件/02-派生件/Vane-节点随动与状态过渡.webm)；SHA-256：25e62a3222afb3c8b0b2563c4041547d1d2057ef1d67df543ff8d083ad721758。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/atmosphere.css；SHA-256：37e3ee0d5e8568ff6598322ef984a300a0cb0a669898d81c99ccb076d7dfddf6。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：c5a8de66cd94f720907ed8b67789dba20005d95d40c63d09f7ed71c58f2104f5。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：ca983957c228109ea29ba01e2d8e7d6e9421d0eb6657deae3af96abef846ee9d。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/currents.css；SHA-256：4eb8c4dc78328d2f77595a1aedd62c5c90ee8d3181c6a3056b761a1fa8459481。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/flight.css；SHA-256：408bfe1d8618b0463b9523626ba81b0443bf86b94194647675ed1fe592e77e67。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/claudecode-color.svg；SHA-256：670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/codex-cloud.svg；SHA-256：9d540a127ffb7676e2829592143b82ed4a8888bb2fd74e2bd0a2a82f83572f48。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/krill.svg；SHA-256：6700e451bbf80fa3a41278f0fb5e31d837249219bf21e2421ef03d81da8f2b02。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/newapi-color.svg；SHA-256：b54496a735b49c4e5d7d1b5f00be9f33e0e4ef3f04a7c4c167dc9209dcae334b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/opencode.svg；SHA-256：7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/prism.svg；SHA-256：8e6de6fba80c58b3860e28055a4255b0bc068c0000ce89f2c74ae22c385a4c88。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/shared.svg；SHA-256：bc0ebf49e9566f3d95ddbe5ae792c49fbee415a89e463d6d998b413780632fdc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/unidentified.svg；SHA-256：09913ec067c61b972bb2bde94e5b3bc3e5030b40725d3340d7ccaad147b18f15。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：592858a04b690f08c057e7e8071905139922120a3a54cfed60763a3e88c3a009。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/nodes.css；SHA-256：28802574e4ff40e9c0b00d2516eda4cc35b3fc5dbcaf7e61a2f2eadd9df84ed9。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/readouts.css；SHA-256：7a7437d5c2749adeb1ad09dd174917b1f79a93cbda358329d078121d8dda5ec2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/signals.js；SHA-256：73ca6229ab03e070c0a4a6cca37492947f3decab953f596e6442203192a70d7c。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/stage.css；SHA-256：e6f98990274f4babde6154e9993149580735587d3f8806f6d47d901c21522c08。

## 收件 EMP-baichuan-riverlight-speed-20261205

Vane 模拟原型 147d36f2e8f3 的横屏和 9∶16 竖屏实际画面。1366 × 768 录屏长 14.64 秒，展示同一次 OpenCode → NewAPI 应答依次经过三档速率和速率待测，曲线、节点和圆盘同步游动。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-游线横屏.png](01-附件/02-派生件/Vane-游线横屏.png)；SHA-256：b3ddbb4ecb463046b32a6016f3dc5517321490cdad9c33f781a4b5ce2136ce7d。
- [Vane-游线竖屏.png](01-附件/02-派生件/Vane-游线竖屏.png)；SHA-256：b546b0c71bcf6bac34afff732d40d1910136d9ede04db45b2966f52026fbaa34。
- [Vane-游线与输出节奏.webm](01-附件/02-派生件/Vane-游线与输出节奏.webm)；SHA-256：d238eefbae4738bc47eda96afad39120d732c42684421c0692e00226d8997499。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/atmosphere.css；SHA-256：b8c9df1bd0f923ce61341940afdff58c48d0dc2b67e802356f20de6e5f6e1d5c。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：b29db6dfc69c15995ff0c85f0d7494ea064c54373dd351213e70607f6cd8c80a。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：ea2fff673b30eda6ad30ee681e4f91edf0ea0c1151e77710e0d4fd4bc24b068e。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/currents.css；SHA-256：ff80ae5945f1708879bf337432e525d08d1f135f6eaf93384bf25c6a9ab12f3f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/flight.css；SHA-256：a78717e55a12e0352cad415195fe96d20468b0890252e244b945b97ade5810d7。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/claudecode-color.svg；SHA-256：670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/codex-cloud.svg；SHA-256：9d540a127ffb7676e2829592143b82ed4a8888bb2fd74e2bd0a2a82f83572f48。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/krill.svg；SHA-256：6700e451bbf80fa3a41278f0fb5e31d837249219bf21e2421ef03d81da8f2b02。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/newapi-color.svg；SHA-256：b54496a735b49c4e5d7d1b5f00be9f33e0e4ef3f04a7c4c167dc9209dcae334b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/opencode.svg；SHA-256：7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/prism.svg；SHA-256：8e6de6fba80c58b3860e28055a4255b0bc068c0000ce89f2c74ae22c385a4c88。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/shared.svg；SHA-256：bc0ebf49e9566f3d95ddbe5ae792c49fbee415a89e463d6d998b413780632fdc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/unidentified.svg；SHA-256：09913ec067c61b972bb2bde94e5b3bc3e5030b40725d3340d7ccaad147b18f15。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：8b09b0b081491a8b0ec885affbea422d8bbe1ab0335fed31193efa395a9dec9d。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/nodes.css；SHA-256：28802574e4ff40e9c0b00d2516eda4cc35b3fc5dbcaf7e61a2f2eadd9df84ed9。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/readouts.css；SHA-256：7a7437d5c2749adeb1ad09dd174917b1f79a93cbda358329d078121d8dda5ec2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/signals.js；SHA-256：e929a92538f10d47c53100b951f7d5dcfde1a4b89c5ebb0030586bb817114ae2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/stage.css；SHA-256：689ebf06787c10c48c802c264d85bff36615e0de03d2693e9e78136dac6e8ed2。

## 收件 EMP-baichuan-orbit-wash-20261205

Vane 模拟原型 cb831adca777 的横屏与 9∶16 竖屏实际画面。1366 × 768 实录长 14.72 秒，展示正常路由里同一条 OpenCode → NewAPI 应答依次经过三档估算输出与速率待测。中央三团柔光随速率改变转速，节点、连线与亮头同步映光。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-光团横屏.png](01-附件/02-派生件/Vane-光团横屏.png)；SHA-256：b02cddfc17d4caa3e747f58b5802cd4e83a3806f699b1cfda53f0f0d44f56e69。
- [Vane-光团竖屏.png](01-附件/02-派生件/Vane-光团竖屏.png)；SHA-256：0599d2b7c242b0855d4558d66a22443ba136b62f6871f0730e57aec19c0baaf6。
- [Vane-光团与路由流光.webm](01-附件/02-派生件/Vane-光团与路由流光.webm)；SHA-256：e85db16b22b3e35e35c45c903251a6171ca20c0ea370d1e4a1232fbe84426c03。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/atmosphere.css；SHA-256：56c9b759fbbbe6d1db3b1cfd9798a050170b338b6ebeb5b15ff10132391ccf67。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.css；SHA-256：b29db6dfc69c15995ff0c85f0d7494ea064c54373dd351213e70607f6cd8c80a。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：e2c2dd575b20d3efc2f9180b9fcd8d1fe3189bef5a1425213c097d132d7613de。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/currents.css；SHA-256：5a08487dacd7554c11b80d5a44d03788e691a93c8f021faedfbad6c24af1b4de。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/flight.css；SHA-256：b874f85b9010f0f8e6a1749d3f78539535935038f2dad73e8a711771f8e1b8f9。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/claudecode-color.svg；SHA-256：670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/codex-cloud.svg；SHA-256：9d540a127ffb7676e2829592143b82ed4a8888bb2fd74e2bd0a2a82f83572f48。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/krill.svg；SHA-256：6700e451bbf80fa3a41278f0fb5e31d837249219bf21e2421ef03d81da8f2b02。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/newapi-color.svg；SHA-256：b54496a735b49c4e5d7d1b5f00be9f33e0e4ef3f04a7c4c167dc9209dcae334b。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/opencode.svg；SHA-256：7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/prism.svg；SHA-256：8e6de6fba80c58b3860e28055a4255b0bc068c0000ce89f2c74ae22c385a4c88。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/shared.svg；SHA-256：bc0ebf49e9566f3d95ddbe5ae792c49fbee415a89e463d6d998b413780632fdc。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/icons/unidentified.svg；SHA-256：09913ec067c61b972bb2bde94e5b3bc3e5030b40725d3340d7ccaad147b18f15。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：285ea45a93a7554f3a07318c16cf486d5a92d6d8172e093fa5e51f6d13917883。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/magpie.svg；SHA-256：bc02dc3ef1af4fb7301bfa8757053001274e57688118c989d5a1aa76ea874280。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/nodes.css；SHA-256：461dde8cbe0810fc44c7c9213aafa7bd395dad5c101f7f7499b14e9c4a6c1b81。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/readouts.css；SHA-256：7a7437d5c2749adeb1ad09dd174917b1f79a93cbda358329d078121d8dda5ec2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/signals.js；SHA-256：e929a92538f10d47c53100b951f7d5dcfde1a4b89c5ebb0030586bb817114ae2。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/stage.css；SHA-256：65edab85a44c00f4ef3d57aa7f56f3b01abb83a4c7b07eac1bdb58ada7adb2f3。

## 收件 EMP-baichuan-orbit-source-20261205

从历史提交 cb831adca777 的 `百川` 目录直接导出 ZIP。21 个文件已逐一比对提交对象，独立解压后已打开原型。来源提交、范围及恢复入口见水镜提案的留档记录。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-旋转光团-cb831ad.zip](01-附件/02-派生件/Vane-旋转光团-cb831ad.zip)；SHA-256：1bae17ddfe227dcf57f16e71d5fb498aa478bd1761c03fe7f797ff3b54a0da1f。
- 派生来源：docs/04-项目资料/04-项目协作资料/01-协作包/COL-EMP-20261204-01-百川请求流向看板/03-迭代资料/2026-12-05/01-水镜材质提案.md；SHA-256：7a94cf19f3a54bd77dcae025158ec7f3f35e7cd800c6e0f0f42df656f3d9b507。

## 收件 EMP-baichuan-glass-study-20261205

取自 0d9033fe241f 的液态玻璃探索稿。横、竖屏静帧与正常应答实录用于比较节点折射、受光方向和留白。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-液态玻璃横屏.png](01-附件/02-派生件/Vane-液态玻璃横屏.png)；SHA-256：ac818b660c9adfd0cde99eaa30a3280b9a806b801fa1dd914fb32fcb842d99c1。
- [Vane-液态玻璃竖屏.png](01-附件/02-派生件/Vane-液态玻璃竖屏.png)；SHA-256：8a612f1bec44984e865283579c86d421f8da661b8460b994b336cd33da11c4aa。
- [Vane-液态玻璃透光.webm](01-附件/02-派生件/Vane-液态玻璃透光.webm)；SHA-256：272ab0d10bccb0cb62e2d3d7069a5a71cd64e5be6f3dac44e73be16989b613f9。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：0ccf87971b3469e39db8be4eeaa8ec857f01813c8b7dcb3ec2d53cb99202b5c0。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：afeab81110eddc30a0a3a7c97788a42a1f8acc5a7adddff630394a84abd5b4f1。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.js；SHA-256：7de26be75d6289ecedbf52e65efccb7f9aa8860f27f8e3c521a0f941e406f0e4。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.css；SHA-256：aee32fbf2ee063121900e64769d0c58ba5953755ec276859a75f6ffc3be8e8dc。

## 收件 EMP-baichuan-lens-transfer-20261205

取自 b09797c244b8 的水镜模拟原型。横屏与竖屏截图及连续应答实录用于比较空闲线路、活动路径和镜缘受光。逐帧测量见本轮记录。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-光效层次横屏.png](01-附件/02-派生件/Vane-光效层次横屏.png)；SHA-256：10bfefd35f31ddc182b6e31d3ab1b8c52724640c5a3aee96c30747c231d926e6。
- [Vane-光效层次竖屏.png](01-附件/02-派生件/Vane-光效层次竖屏.png)；SHA-256：fca8aff3fdc680f7424a6b8425eabc6e3f6ce16f10ead728e70fb8d0ab78e14f。
- [Vane-镜缘连续受光.webm](01-附件/02-派生件/Vane-镜缘连续受光.webm)；SHA-256：a037392da41fa3719fa88023ef2b2638235742dee4ee78cab19df8302c11ed30。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：774af00d5215dba9bc739071fd3de18b5689ee762fc525ad63810fcf70000267。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.css；SHA-256：abbe6032223678651a9f600fd77de553c1444b10115acd354987ac4136ec0bda。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.js；SHA-256：90820643628f85ce3c2f45c89a39fd9701318ea67d6225fa62ba716db17bb8b2。

## 收件 EMP-baichuan-plumage-20261205

取自 14f9232f3123 的 Vane 水镜离线原型。Chromium 放大录制网关局部，依次展示模拟的 429、下一次尝试和持续应答，用于评审喜鹊翼色和接光时机。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-喜鹊羽色与改道接光.webm](01-附件/02-派生件/Vane-喜鹊羽色与改道接光.webm)；SHA-256：2a16acd8040116b2d7e654348b001f6f4833e4ba187227658c1ef31367d5074d。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：400279bc79e353e108b46f220aa9913077c1fcfbd3eb72642e55555f75a9f8be。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：02a3a23f8c164546487202f65cfd4262dd0027649ed3e522ef6349d9f3137a68。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/signals.js；SHA-256：ecdc9438cb76ae4fdb091f0d0f8201259f09cb93abfc78bf4f7d6c764604496a。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.css；SHA-256：7b3a75dd8ea66fa9cbb7214513559d6bbf57243bfce2295da293609250157fb7。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.js；SHA-256：62865e7ec193a5a87b6694647eb86638ae8c753643955cabf0e3fbb2c40b1796。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/plumage.js；SHA-256：76b4658c33af8e21004d8e80a22c93e1ef76795ef25951a3a04b646fb113361e。

## 收件 EMP-baichuan-full-field-20261205

来自 8bbb959049de 的离线正常应答原型。三个 Chromium 视口和主题截图用于对照整屏余光、指标及请求区布局。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-整屏水镜横屏.png](01-附件/02-派生件/Vane-整屏水镜横屏.png)；SHA-256：b93c51a2513d928a8a4197e53b6ed4077ec6b2a311aeef7a8e9da94c895bfc21。
- [Vane-整屏水镜竖屏.png](01-附件/02-派生件/Vane-整屏水镜竖屏.png)；SHA-256：d48ab26aca3048709911f13b299ad71162aeaf0e12c93ff97ef3ef56b763ed76。
- [Vane-整屏水镜浅色.png](01-附件/02-派生件/Vane-整屏水镜浅色.png)；SHA-256：4533271c8a683e92062899db16e5e8440e86e8aab5cddc0dce7f79dd858b5573。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：6bae0f50a21ed7a020a8f270cf4dcbe95d681b77c1546b12ca2ca7ca1434c310。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：1436a9621b35c7dbad6892dc3b0340f3c1baaa1560b679f352cf2040337f4ae1。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.css；SHA-256：d7e5bf58d7379f47e9f75ae2639920191574acd418a5e34843695c3f80a303e7。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens.js；SHA-256：6bf4b4916d2aa56a46fd10296ce3fff46d8abd5503de0fda23de4c1cca2a41d5。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens-interface.css；SHA-256：03e94bffc259d03371603f373ffb1b4d11353b32d7c03a71cb4a4c1e9e6fa05f。

## 收件 EMP-baichuan-detail-tap-20261205

Vane 水镜离线样稿 b7818758da2d 的 Chromium 交互实录与竖屏截图，供评审节点换选、点空白返回与改道详情。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-点选与点空白返回.webm](01-附件/02-派生件/Vane-点选与点空白返回.webm)；SHA-256：42452f22cabd9b5356896067e547128bb9e1f3e0a49491e8f122dcc6c856dd00。
- [Vane-竖屏请求详情点选.png](01-附件/02-派生件/Vane-竖屏请求详情点选.png)；SHA-256：5b7a659f9bd07e60b5cec17aa544ffdd485efafe7011bd9d2ad8e103aaa10b77。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：82f94062503ab3474eccfa6fc2f151c58977773d02db07100d217b06f002d859。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：29a8b083815c63cdea8694a800fbf117604a08268d389593ffae3231ab95901c。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens-interface.css；SHA-256：b2d5e16a4fe9a8333ca6a72a389ceb59aa8789fd69fff9b82edb9ddab621fdc5。

## 收件 EMP-baichuan-portrait-dock-20261205

Vane 水镜离线原型 dcbabe55c488 的 540 × 960 浏览器触屏模拟实录，展示节点分布、相关请求、改道耗时与点画布收起。

接收／形成日：2026-12-05；敏感级别：internal。

- [Vane-竖屏一屏展开与收起.webm](01-附件/02-派生件/Vane-竖屏一屏展开与收起.webm)；SHA-256：3e967ac0d4cb617b8e07d25a7dc411f0e9a6c2585a659ef03244f946a2b9bb9c。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/index.html；SHA-256：178f422195b5f04c2a280cc2900c870c88723c0e7a390cc23df50e76fa49bdc9。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/board.js；SHA-256：6b1df86f7bbf3d277c9545837650842e14fc92e5685b54c34d5ccfcb759ef72f。
- 派生来源：docs/04-项目资料/02-项目支撑资料/03-设计与架构/01-产品原型/百川/lens-interface.css；SHA-256：3775b4228e454b906f09c9490429c59b67141f6f67c1420e1107edb912d3a2ab。
