# ezio-magpie-plugins

Magpie 插件项目。首个插件是 [Vane](plugins/page-vane/README.md)，用于查看客户端请求经 Magpie 流向哪些渠道。

Vane 可从私有仓库的 Release 下载并以本地目录安装。开发和复测入口见插件目录。

源码工作树维护插件包。同仓 `docs/governance-main` 分支维护需求、设计讨论和后续验收资料。

## 共享组件与独立安装包

`packages/ui/` 维护主题、材质、设置与节点选择器。`packages/icons/` 维护图库、图形与匹配规则。插件目录中的 `page/shared/` 由下列命令生成，Magpie 安装时可直接读取同一目录内的资源。

```sh
bun tools/build-plugin.mjs page-vane
bun tools/build-plugin.mjs page-vane --check
bun tools/build-plugin.mjs page-vane --package
```

共同原型使用 `node tools/sync-prototype-ui.mjs /原型目录/Vane` 同步公共 UI，追加 `--check` 核对原型与源码的资源内容。Superba 配置布局也由该命令同步。

打包输出位于 `dist/`，其中包含 Vane ZIP 与 SHA-256 校验文件。组件对照页可用 `bun tools/preview-components.mjs /原型目录/Vane` 生成，打开 `dist/vane-components/components.html`。
