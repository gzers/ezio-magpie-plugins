# Vane

Vane 实时画出 Magpie 的请求流向，从发起请求的 Agent 到接手的渠道，一眼就能看清。用快捷入口在外部浏览器打开看板，全屏放在副屏上，手头的事照常做，抬眼就能看到哪些请求还在跑。

## 0.3.0 变更

- 从拓扑节点进入相关请求，点行原位展开。更新实时速度、状态和耗时，保留阅读位置和已展开的内容。
- 把多次尝试放到同一时间轴，点尝试对照线路、各段耗时、实际席位和模型链路。可展开候选、排除原因、缓存和上下文分类。
- 按模型和状态筛选所选时段内已留存的请求。标明有近期轨迹或仅有账本。回放使用已留存的尝试顺序。

## 安装与升级

在 Magpie 的插件安装入口添加 `npm:magpie-vane`，打开侧栏「Vane概览」。也可从有访问权限的 GitHub Release 下载 ZIP，按下方固定路径安装说明操作。从本地 ZIP 切换到 npm 安装时，先导出 Vane 配置 JSON 并停用旧条目，再安装 npm 包并导入配置。两个条目共用同一个本机服务端口。[npm](https://www.npmjs.com/package/magpie-vane) · [GitHub Release](https://github.com/gzers/ezio-magpie-plugins/releases)

Magpie 内嵌看板和托管独立网页共用配置渠道目录。供应商启停按 Magpie 配置开关显示，固定节点选择器会在目录和 Agent 观测数据到达后更新。目录读取不完整时显示可确认的渠道及覆盖提示。

## 0.2.2 私有内测

在 [Vane 0.2.2](https://github.com/gzers/ezio-magpie-plugins/releases/tag/vane-v0.2.2) 下载 `vane-0.2.2.zip`，用 `SHA256SUMS.txt` 校验后解压。首次安装时，将解压后的目录放在一个长期保留的固定路径，例如 `~/.local/share/ezio-magpie-plugins/vane`，再在 Magpie 添加这个目录。简体中文侧栏入口是「Vane概览」。

Magpie 按绝对路径识别本地插件。升级时，把新版本解压到临时位置，将原安装目录移到备份位置，再将新目录移到原安装路径。随后用 `magpie plugin add /原安装路径/vane` 重新加载，Magpie 会保留该条目的启停状态和选项。「检查更新」用于 Magpie 管理的包源，本地 ZIP 通过替换目录升级。插件名为 Vane，版本号显示在版本字段和下载文件名中。

已经按 `vane-0.2.0` 等带版本号的目录安装时，先从「已安装 → 选项」备份 JSON，再停用原条目。添加固定路径后，到「Vane概览 → 设置 → 常规 → 看板」导入 JSON 并应用。确认生效后，可以移除旧注册。旧版和新版共用同一个服务端口。

Magpie 内嵌看板右上角提供在浏览器中打开的入口。独立网页右上角提供全屏按钮，浏览器不支持时显示不可用状态。Mac 桌面宿主打开系统默认浏览器。Magpie Web 提供可选择复制的本机地址。服务运行时可用 [本机看板](http://127.0.0.1:43691/) 直接访问。在「常规 → 看板」可以隐藏快捷入口。

安装在 Magpie 时，侧栏看板、宿主设置和从本机打开的独立网页共用当前插件的 Magpie 选项。返回、Esc 和应用会校验、保存并回读，失败时保留草稿。独立网页通过 Magpie CLI 写回已识别的安装；宿主或注册不可识别时，网页设置会提示改用内嵌入口。可在任一看板导出完整 JSON。通过 `bun index.mjs` 单独运行时，可以在浏览器保存配置，默认写入 `~/.config/magpie/vane-standalone.json`，也可用 `VANE_CONFIG_FILE` 指定文件。

供应商的启停筛选取决于宿主返回的字段。Magpie 0.1.5631 的 `providers:list` 只提供 ID 和名称，因此这些渠道显示「状态未知」。路由记录仍反映实际观测到的供应商。图标绑定可以为未知状态的渠道保存。配置需要在同名安装之间迁移时使用 Vane 的 JSON 文件。

## 0.1.0-alpha.1 私有内测安装

已验证 macOS 上的 Magpie `0.1.5631`。从私有仓库的 [Vane Release](https://github.com/gzers/ezio-magpie-plugins/releases/tag/vane-v0.1.0-alpha.1) 下载 `vane-0.1.0-alpha.1.zip`，解压到准备长期保留的位置。在终端把下面的路径替换成解压后的 `vane-0.1.0-alpha.1` 目录。

```sh
/Applications/magpie.app/Contents/MacOS/magpie plugin add /你的路径/vane-0.1.0-alpha.1
```

打开 Magpie 的「插件」页刷新安装列表，再点侧栏「概览」。如果桌面仍保留更新前加载的页面，可以在 Magpie 窗口按 `⌘R` 后再打开「概览」。

插件服务运行后，同一台电脑可以直接打开 [独立网页](http://127.0.0.1:43691/)。单独运行时可在解压目录执行 `bun index.mjs`。服务只绑定本机 `127.0.0.1:43691`，同一端口只需要一个实例。开发配置可用 `MAGPIE_ADDR` 指向本机其他网关端口。

如果装过早期误标为 `1.0.0` 的包，先在 Magpie 停用旧实例，再添加 Alpha 的目录。两个版本使用同一个本机端口。卸载时传入安装时的目录路径。

```sh
/Applications/magpie.app/Contents/MacOS/magpie plugin rm /你的路径/vane-0.1.0-alpha.1
```

Vane 读取本机网关可见的用量账本、活动事件和近期轨迹。近期轨迹超出留存后，归档记录仍可显示终态和计量；有尝试过程的终态才提供本地回放。插件不会提供重新发送上游请求的操作。

## 显示设置

在 Magpie 的「设置 → 插件 → Vane 设置」可保存主题、默认时间范围、动效和节点图标。主题默认为跟随系统，也可固定浅色或深色。看板右上的主题菜单和时间快捷筛选调整当前视图。通过浏览器打开同一个 Vane 本地服务时，也会读取 Magpie 已保存的偏好。

「扩展 → 插件 → 已安装」中的「选项」可查看和编辑同一份 JSON。手动图标按 Agent 标识和供应渠道 ID 保存，供应渠道清单来自 Magpie。图标可以恢复为自动。

## 复测

源码仓库的 `tests/` 包含双引擎页面回归、Magpie Web 宿主测试和竖屏长测。设置 `VANE_BUN` 指向 Bun 可执行文件，`PLAYWRIGHT_MODULE` 指向已安装 Chromium、WebKit 的 `playwright-core` 模块。

```sh
node tests/board.cjs
node tests/route-detail.cjs
node tests/options.cjs
node tests/provider-directory.cjs
node tests/model-readings.cjs
python3 tests/hosted.py
node tests/takeover.cjs
VANE_WINDOW_POSITION=-795,0 node tests/portrait.cjs
```

`VANE_WINDOW_POSITION` 按被测竖屏在系统中的坐标调整。`VANE_PACKAGE` 可让 `hosted.py` 验证解压后的候选制品。该脚本在隔离配置中把服务移到随机端口，避免干扰现有桌面插件。
