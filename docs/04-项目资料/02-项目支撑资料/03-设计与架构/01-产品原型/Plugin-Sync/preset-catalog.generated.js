// Generated from plugins/plugin-sync/presets by tools/sync-prototype.mjs.
const registeredPlugins = [
  {
    "package": "magpie-vane",
    "name": "Vane",
    "supportedSince": "2026-12-09",
    "projectUrl": "https://github.com/gzers/ezio-magpie-plugins/tree/main/plugins/page-vane",
    "resources": [
      {
        "id": "vane",
        "name": "Vane",
        "scope": "同步外观设置、绑定关系及自定义图标。",
        "delivery": "files",
        "verification": "双配置档通过 Vane 校验器恢复并验证还原",
        "sourceIds": [
          "config",
          "icons"
        ]
      }
    ],
    "schemaVersion": 1,
    "verifiedWith": "0.4.6",
    "adapter": "vane-backup",
    "root": {
      "type": "profile",
      "relative": "vane"
    },
    "scope": "同步 Vane 外观、图标资源与绑定关系。",
    "restore": "通过 Vane 的备份校验和导入接口恢复配置与引用资源。",
    "excludes": [
      "服务密钥",
      "WebDAV 凭据",
      "写锁与运行缓存"
    ],
    "sources": [
      {
        "id": "config",
        "file": "config.json",
        "scope": "外观设置与绑定关系",
        "kind": "file",
        "include": [
          "displays",
          "appearance",
          "iconLibrary",
          "bindings"
        ]
      },
      {
        "id": "icons",
        "file": "blobs",
        "scope": "图标库和外观配置引用的内容寻址资源",
        "kind": "directory",
        "include": [
          "blobs/sha256/<digest>"
        ]
      }
    ]
  },
  {
    "package": "magpie-gemini-web",
    "name": "magpie-gemini-web",
    "scope": "同步 Google AI Studio、Gemini Web 的服务连接、账号卡与模型选择。",
    "supportedSince": "2026-12-09",
    "projectUrl": "https://github.com/BUKOWSKIREAL/magpie-gemini-web",
    "resources": [
      {
        "id": "ai-studio",
        "name": "Google AI Studio",
        "delivery": "service",
        "scope": "远端连接、卡片绑定、模型勾选与连接代理",
        "requirement": "请先部署 AIStudio2API 并在服务端登录 Google，各设备须能访问同一服务。",
        "verification": "macOS 推送、Linux Magpie 恢复并调用 Hydrogen 成功",
        "sourceIds": [
          "plugin-registration",
          "service-auth",
          "login-cards",
          "provider-settings"
        ]
      },
      {
        "id": "gemini-web",
        "name": "Gemini Web",
        "delivery": "service",
        "scope": "远端连接、卡片绑定、模型勾选与连接代理",
        "requirement": "请先部署 Gemini-Web 并在服务端登录 Google，各设备须能访问同一服务。",
        "verification": "macOS 推送、Linux Magpie 恢复并调用 Hydrogen 成功",
        "sourceIds": [
          "plugin-registration",
          "service-auth",
          "login-cards",
          "provider-settings"
        ]
      }
    ],
    "schemaVersion": 1,
    "verifiedWith": "0.21.0",
    "adapter": "service-connection",
    "root": {
      "type": "profile",
      "relative": ""
    },
    "restore": "按所选供应商合并本机连接，重建或复用账号卡片，两项共用的插件登记只处理一次。",
    "excludes": [
      "服务端 Google 账号池和 Cookie",
      "Unraid 后端数据库、管理密钥",
      "其他供应商的配置"
    ],
    "sources": [
      {
        "id": "plugin-registration",
        "file": "plugins.json",
        "shared": true,
        "scope": "插件登记与局域网 HTTP 许可（同一插件共用一份）",
        "kind": "file",
        "include": [
          "spec",
          "options.allowInsecureBaseURL",
          "options.studio.allowInsecureBaseURL"
        ]
      },
      {
        "id": "service-auth",
        "file": "plugin-auth.json",
        "fields": [
          "服务地址",
          "API Key"
        ],
        "scope": "所选供应商的服务地址与连接密钥",
        "kind": "file",
        "include": [
          "remoteMode",
          "metadata.baseURL",
          "serviceApiKey"
        ],
        "encryptedFields": [
          "serviceApiKey"
        ]
      },
      {
        "id": "login-cards",
        "file": "logins.json",
        "fields": [
          "连接卡"
        ],
        "scope": "连接卡关联、启用与首选状态",
        "kind": "file",
        "include": [
          "cardBinding",
          "enabled",
          "preferred"
        ]
      },
      {
        "id": "provider-settings",
        "file": "providers.json",
        "fields": [
          "卡片别名",
          "连接代理",
          "模型勾选"
        ],
        "scope": "卡片显示名称、连接代理与勾选的模型",
        "kind": "file",
        "include": [
          "accountNames",
          "models",
          "proxy"
        ]
      }
    ]
  },
  {
    "package": "magpie-plugin-sync",
    "name": "Plugin Sync",
    "supportedSince": "2026-12-09",
    "projectUrl": "https://github.com/gzers/ezio-magpie-plugins",
    "resources": [
      {
        "id": "plugin-sync-rules",
        "name": "共享同步规则",
        "scope": "同步共享规则与已登记设备的路径清单。",
        "delivery": "manifest",
        "verification": "已验证两台设备恢复共享规则并保留各自路径",
        "sourceIds": [
          "shared-rules",
          "device-mappings"
        ]
      }
    ],
    "schemaVersion": 1,
    "adapter": "snapshot-manifest",
    "root": {
      "type": "manifest"
    },
    "scope": "同步共享规则与已登记设备的路径清单。",
    "restore": "按设备 ID 与稳定路径 ID 合并清单。目标机使用自己的绑定并在执行前重新核验。",
    "excludes": [
      "WebDAV 密码和快照解锁口令",
      "本机同步基线、缓存与临时文件"
    ],
    "sources": [
      {
        "id": "shared-rules",
        "location": "WebDAV 快照清单",
        "scope": "上次确认的勾选、同步方向、逐文件规则与自定义路径定义",
        "kind": "manifest",
        "include": [
          "selection",
          "strategy",
          "fileRules",
          "customItems",
          "pathDefinitions"
        ]
      },
      {
        "id": "device-mappings",
        "kind": "manifest",
        "location": "加密设备清单",
        "scope": "已登记设备、路径位置及绑定状态",
        "include": [
          "deviceId",
          "displayName",
          "itemId",
          "pathId",
          "resolvedPath",
          "bindingStatus",
          "reportedAt"
        ]
      }
    ]
  }
];
