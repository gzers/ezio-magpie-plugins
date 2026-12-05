# Vane

Vane 展示客户端请求经 Magpie 发往哪个渠道、应答如何回传，以及归档用量、路由尝试和上下文摘要。当前源码的 Magpie 简体中文菜单为「Vane概览」，繁体为「Vane概覽」，英文为「Vane」。下方的 Alpha.1 安装包沿用发行时的「概览」入口。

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
python3 tests/hosted.py
node tests/takeover.cjs
VANE_WINDOW_POSITION=-795,0 node tests/portrait.cjs
```

`VANE_WINDOW_POSITION` 按被测竖屏在系统中的坐标调整。`VANE_PACKAGE` 可让 `hosted.py` 验证解压后的候选制品。该脚本在隔离配置中把服务移到随机端口，避免干扰现有桌面插件。
