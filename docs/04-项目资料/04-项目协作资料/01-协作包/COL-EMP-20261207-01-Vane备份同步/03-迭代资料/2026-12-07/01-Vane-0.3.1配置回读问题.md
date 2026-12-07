# Vane 0.3.1 配置回读问题

2026-12-07，根据本机安装和发布源码 `17b6d62` 核对。复现使用隔离的 Chromium 和临时配置目录，只写入测试图标。本机安装只做只读检查与导入预检。

## R01 内嵌与副屏的外观选择

同一 Magpie 配置目录下，Vane 用 `vane/config.json` 保存一份配置。`appearance.profiles` 保存两端共享的外观方案和历史修订，`displays.embedded.active` 和 `displays.standalone.active` 各自记录当前启用的方案与修订。默认时段、节点展示和固定顺序也按场景保存，背景底色只支持副屏。图库、绑定和节点独立配色由两端共用。

本机配置和两个场景的读取接口一致。内嵌当前启用「回澜」，副屏当前启用「星空」，都是分别保存的内置方案。当前配置中无自定义外观修订。隔离测试创建并保存副屏自定义浅色方案，刷新后副屏仍启用该方案；内嵌能读到同一个方案与修订，但仍启用「回澜」。

后续验收应覆盖设置中编辑哪一端、两端切到同一精确修订、只更新其中一端后另一端仍使用原修订，以及普通刷新、返回和宿主重启读回。设置页可以更明确显示正在编辑的场景和当前启用修订。若同一端已经保存但刷新失效，按持久化缺陷继续记录。

[场景及共享字段](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/data.mjs#L43) · [配置读取](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/browser.mjs#L7)

## R02 保存设置会清除本地图标绑定

本机导入时读回 16 张图库图标和 27 条绑定。本次磁盘索引、CLI 及两端配置接口一致显示图库 16 张、显式绑定 0 条。复测时只预检恢复，工具确认可复用 16 张现有图、恢复 27 条可用绑定，3 条仍因当前目录中缺少节点而跳过。

隔离复现过程：

1. 给隔离供应商导入一张图片和一条绑定。直接刷新，内嵌与副屏的配置接口均读到 `source: 'local'` 及 `local:` 引用。
2. 在副屏只切换内置外观并保存。请求仍携带原 `source: 'local'`。保存返回成功，图片依旧在图库，但两端读回的绑定已缺少图标引用。
3. 再打开设置并保存一次。没有图标或色值的空绑定被清除，刷新后两端均无绑定。

`flatOptions()` 将本地图库引用投影为 `source: 'local'`。设置页保存时把这些原有记录随常规表单送回。`saveBrowser()` 通过 `legacyBindings()` 重建整组绑定，转换只把 `source: 'library'` 转回 `iconId`，遗漏 `local`。因此修改无关设置也能清除共用绑定。图库文件使用独立索引和摘要存储，仍然存在。

修复候选：保存外观、常规或节点展示时保留共享绑定。绑定写入仅处理实际修改的节点，正确往返本地图库、通用图标、HTTPS 地址和独立配色，并保留显式清除图标的行为。升级后可用已有清单只补缺失绑定，不覆盖后来手动改绑。开发验收须覆盖 CLI 导入后两端刷新、保存任一场景及设置重启。WebDAV 发布前用修复后的配置双端同步，核对图片和绑定一起读回，避免把已丢失绑定的配置视为完整快照。

[图标投影](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/data.mjs#L67) · [回写转换](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/data.mjs#L36) · [浏览器保存](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/browser.mjs#L47)

## R03 外观版本提示已保存，直接刷新会丢失

Chromium 与 WebKit 均复现。从已保存的自定义方案打开详情，修改方案名称，点击「保存新版本」。界面显示「已保存」，此时配置文件未变化；直接刷新后，仍只有原有的两条版本。该按钮只在当前页面建立草稿修订，设置页「应用」、保存返回等入口才提交服务器。应用并刷新可读回已提交的自定义修订。

候选验收：若按钮保留「保存新版本」，成功提示必须在服务写入并读回后显示。若设计采用统一提交，按钮和状态均须明确显示待应用，并在返回或刷新前清楚告知。要检查导入、编辑旧版本另存及失败后的草稿保留。

[外观详情按钮](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/page/settings/appearance-profiles.js#L280) · [设置提交](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/page/settings/editor.js#L624)

## R04 缺省字段的旧 JSON 恢复覆盖已有设置

Chromium 与 WebKit 均以仅包含 `{"window":"7d"}` 的旧 JSON 复现。确认恢复后，两端时段变为近 7 天，未出现在文件里的直显数量、排序、空闲供应商和固定节点同时被恢复为默认值，内嵌网页快捷入口重新开启。测试中原有外观历史、两端启用版本、图库和绑定未受这次旧 JSON 恢复影响。

原因是旧版输入先补齐默认字段，恢复再整体写入两端的常规和节点展示设置。候选验收：旧 JSON 仅应用文件中明确提供的字段，预览显示影响哪一端和具体改动。完整 ZIP 的整体恢复仍需在确认前说明替换范围。

[旧 JSON 解析](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/options/index.mjs#L87) · [恢复逻辑](https://github.com/gzers/ezio-magpie-plugins/blob/vane-v0.3.1/plugins/page-vane/configuration/backup.mjs#L122)

## 扩展核查结果

隔离样例包括两端不同的时段与启用版本、固定节点顺序、副屏深浅底色、自定义外观历史、双主题 SVG 和速度权重、样式参数、未绑定图片、通用图标、本地图标、HTTPS 地址和独立配色。Chromium 与 WebKit 均通过普通刷新和完整 ZIP 解包恢复，目标配置与原配置逐字段相同（目标单独生成写入代数）。普通设置保存保留了上述字段及资源，已确认的例外是 R02 的本地图标引用。验证未使用个人图库，也未写入本机 Magpie 配置。

## 场景说明原型

常规、外观方案、节点展示页的顶部显示「编辑场景」，并在标签下提示字段归属。外观页说明两端共用方案和版本历史，各自选择生效修订。节点图标和备份同步页隐藏场景切换，各自说明共用范围。常规只在内嵌显示独立网页快捷入口，只在副屏开放底色设置。

Chromium 评审壳横屏、WebKit 540 × 960 和 Chromium 390 × 700 测试通过。检查了两个场景分别修改时段、切回后读回、仅适用场景的开关、页面说明和窄窗横向溢出；另查看横竖屏截图。[外观场景说明](http://127.0.0.1:53917/index.html?review=routing&options=appearance) · [副屏常规配置](http://127.0.0.1:53917/index.html?review=routing&options=general&options-scope=standalone) · [节点图标共用说明](http://127.0.0.1:53917/index.html?review=routing&options=icons)
