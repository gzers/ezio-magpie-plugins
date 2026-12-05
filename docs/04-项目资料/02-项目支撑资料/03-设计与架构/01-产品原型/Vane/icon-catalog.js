'use strict'

// A supplier owns its icon. The configured channels keep their host names and IDs.
const configuredSuppliers = [
  ['krill', 'Krill', 'channels/krill-brand.svg', [['krill-1', 'Krill-1'], ['krill-2', 'Krill-2']]],
  ['maofei', 'MaoFei', 'channels/maofei-brand.svg', [['maofei', 'MaoFei'], ['maofei-claude', 'MaoFei-Claude'], ['maofei-cnm', 'MaoFei-CNM']]],
  ['gzgg-newapi', 'GZGG-NewApi', 'channels/gzgg.svg', [['gzgg-newapi', 'GZGG-NewApi']], 'gzgg', 'gzgg-new-api'],
  ['codekey', 'CodeKey', 'channels/codekey-brand.svg', [['codekey', 'CodeKey']]],
  ['a6api', 'A6api', 'channels/a6api-brand.svg', [['a6api', 'A6api'], ['a6api-gemini', 'A6api-Gemini']], 'a6'],
  ['mdjk', 'MDJK', 'library/openai.svg', [['mdjk', 'MDJK']]],
  ['yunshu', 'YunShu', 'newapi-color.svg', [['yunshu', 'YunShu']]],
  ['input', 'Input', 'channels/input-brand.svg', [['input-1', 'Input-1'], ['input-2', 'Input-2']]],
  ['agentrouter', 'AgentRouter', 'newapi-color.svg', [['agentrouter-1', 'AgentRouter-1'], ['agentrouter-2', 'AgentRouter-2'], ['agentrouter-3', 'AgentRouter-3']]],
  ['ciii', 'Ciii', 'channels/ciii-brand.svg', [['ciii-1', 'Ciii-1'], ['ciii-2', 'Ciii-2']]],
  ['justdowoker', 'JustDoWoker', 'channels/justdowoker.svg', [['justdowoker-1', 'JustDoWoker-1'], ['justdowoker-2', 'JustDoWoker-2']]],
  ['pite', 'Pite', 'channels/pite.svg', [['pite', 'Pite']]],
  ['seekai', 'SeekAi', 'newapi-color.svg', [['seekai-1', 'SeekAi-1'], ['seekai-2', 'SeekAi-2'], ['seekai-3', 'SeekAi-3']]],
  ['tokeasy', 'TokEasy', 'channels/tokeasy-brand.svg', [['tokeasy', 'TokEasy']]],
  ['vsllm', 'Vsllm', 'channels/vsllm.svg', [['vsllm', 'Vsllm']]],
  ['codex', 'Codex', 'codex-cloud.svg', [['codex', 'Codex']]],
  ['agy-cli', 'Antigravity', 'library/antigravity-color.svg', [['agy-cli', 'Antigravity (local agy CLI)']]],
  ['google', 'Google Gemini', 'library/gemini-color.svg', [['ai-studio', 'Google AI Studio'], ['gemini-web', 'Gemini Web']]],
]
const configuredChannels = configuredSuppliers.flatMap(([supplier, supplierName, file, channels, ...aliases]) =>
  channels.map(([id, name]) => ({ id, name, file, supplier, supplierName, aliases, group: 'provider' })))
const channelsById = new Map(configuredChannels.map(channel => [channel.id, channel]))

// Snapshot of Magpie 0.1.5631 client identities and channel presets.
const nodeIconRows = {
  agent: [
    ["aionui", "AionUi", null],
    ["air", "Air", null],
    ["air-ide", "Air IDE", null],
    ["alma", "Alma", null],
    ["amp", "Amp", "library/amp-color.svg"],
    ["ante", "Ante", null],
    ["antigravity", "Antigravity", "library/antigravity-color.svg"],
    ["agy", "Antigravity CLI", "library/antigravity-color.svg", "antigravity-cli"],
    ["aside", "Aside", null],
    ["astrbot", "AstrBot", null],
    ["atomcode", "AtomCode", null],
    ["avibe", "Avibe", null, "vibe", "vibey", "avibe-os"],
    ["bob", "Bob", null],
    ["bub", "Bub", null],
    ["catpaw", "CatPaw", null],
    ["cc-haha", "cc-haha", null],
    ["cherrystudio", "Cherry Studio", "library/cherrystudio-color.svg"],
    ["cindy", "Cindy", null],
    ["claude", "Claude Code", "claudecode-color.svg", "claude-code", "claude-cli"],
    ["claude-desktop", "Claude Desktop", "library/claude-color.svg"],
    ["claude-science", "Claude Science", "library/claude-color.svg"],
    ["cline", "Cline", "library/cline.svg", "cline-cli"],
    ["codebuddy", "CodeBuddy", "library/codebuddy-color.svg", "codebuddy-code", "cbc"],
    ["codex", "Codex", "codex-cloud.svg", "openai-codex"],
    ["commandcode", "Command Code", "library/commandcode.svg", "command-code", "cmd"],
    ["copilot", "Copilot CLI", "library/githubcopilot.svg", "gh-copilot"],
    ["copilot-jetbrains", "Copilot for JetBrains", "library/githubcopilot.svg"],
    ["craft-agents", "Craft Agents", null, "craft", "craftagents", "craft-agent"],
    ["crush", "Crush", null],
    ["curl", "curl", null],
    ["cursor", "Cursor CLI", "library/cursor.svg", "cursor-agent"],
    ["cursor-local", "Cursor Private Inference", "library/cursor.svg", "cursor-private-inference"],
    ["dsbot", "DeepSeek Bot", "library/deepseek-color.svg"],
    ["dsh", "DeepSeek Harness", "library/deepseek-color.svg"],
    ["deveco", "DevEco", null],
    ["devin", "Devin", "library/devin.svg"],
    ["dim", "Dim", null, "dima", "dimcode-alpha"],
    ["dimcode", "DimCode", null],
    ["droid", "Droid", null, "droid-cli"],
    ["empryo", "Empryo", null, "soulforge"],
    ["feynman", "Feynman", null],
    ["flowdown", "FlowDown", null],
    ["fx", "fx", null],
    ["gemini", "Gemini CLI", "library/geminicli-color.svg", "gemini-cli"],
    ["goose", "Goose", "library/goose.svg"],
    ["grok-app", "Grok", "library/grok.svg"],
    ["grok", "Grok Build", "library/grok.svg", "grok-build"],
    ["hermes", "Hermes Agent", null, "hermes-agent"],
    ["hindsight", "Hindsight", null, "hindsight-agent"],
    ["infinitary", "Infinitary", null],
    ["jcode", "jcode", null],
    ["kettu", "Kettu", null],
    ["kigi", "Kigi", null],
    ["kimi", "Kimi Code", "library/kimi.svg", "kimi-code", "kimi-cli"],
    ["kimi-code-desktop", "Kimi Code Desktop", null],
    ["kirocrew", "Kiro Crew", null, "kiro-crew", "crew"],
    ["kun", "Kun", null],
    ["liveagent", "LiveAgent", null, "live-agent", "k-brain", "kbrain"],
    ["lobehub", "LobeHub", "library/lobehub-color.svg"],
    ["lody", "Lody", null],
    ["magpie", "magpie", "library/magpie.svg"],
    ["memory", "Memory", null],
    ["mimocode", "MiMo Code", null],
    ["minimax-code", "MiniMax Code", "library/minimax-color.svg", "mcode"],
    ["miniq", "miniQ", null],
    ["morph", "Mister Morph", null, "mistermorph", "mister-morph"],
    ["vibe", "Mistral Vibe", "library/mistral-color.svg", "mistral-vibe"],
    ["mothx", "MothX", null],
    ["mu", "mu", null],
    ["muse", "Muse Code", "library/meta-color.svg", "muse-code", "musecode"],
    ["nanobot", "nanobot", null, "nanobot-ai"],
    ["newmax", "NewMax", null, "newmax-ai", "newmaxai"],
    ["nowledge-mem", "Nowledge Mem", null],
    ["obsidian", "Obsidian", "library/obsidian.svg", "obsidian-copilot"],
    ["oi", "oi", null],
    ["omo", "OmO", null, "oh-my-openagent", "omo-ai"],
    ["omp", "omp", null, "oh-my-pi"],
    ["open-code-review", "Open Code Review", null],
    ["openbot", "OpenBot", null, "open-bot"],
    ["openchamber", "OpenChamber", null],
    ["openclaw", "OpenClaw", "library/openclaw.svg"],
    ["opencode", "OpenCode", "opencode.svg"],
    ["hanako", "OpenHanako", null, "openhanako", "hana", "hanaagent"],
    ["openmausbot", "OpenMausBot", null, "omb", "openmaus", "open-maus-bot"],
    ["openpencil", "OpenPencil", null, "open-pencil", "openpencil-desktop"],
    ["orca", "Orca", null],
    ["paimon", "Paimon", null],
    ["paseo", "Paseo", null, "getpaseo"],
    ["pencil", "Pencil", null, "pen.dev", "pen-dev", "pendev"],
    ["penguin", "PenguinHarness", null],
    ["pi", "Pi", "library/pi.svg"],
    ["pi-desktop", "PI-Desktop", null],
    ["popagent", "PopAgent", null, "pop-agent", "popagent-ai"],
    ["prime-agent", "Prime Agent", null],
    ["proval", "Proval", null],
    ["qoder", "Qoder", "library/qoder.svg"],
    ["qoder-cn", "Qoder CN", "library/qoder.svg"],
    ["qwen", "Qwen Code", "library/qwen-color.svg", "qwen-code", "qwen-cli"],
    ["qwenpaw", "QwenPaw", null],
    ["raft", "Raft", null],
    ["raycast", "Raycast", null, "raycast-ai"],
    ["reasonix", "Reasonix Studio", null, "reasonix-studio"],
    ["shelley", "Shelley", null],
    ["snow", "Snow CLI", null, "snow-cli", "snow-ai", "snow-app"],
    ["stepcode", "StepCode", "library/stepfun-color.svg"],
    ["t3code", "T3 Code", null, "t3", "t3-code"],
    ["tinycast", "Tinycast", null],
    ["tuanjie-cowork", "Tuanjie Cowork", null, "tuanjie", "tjcowork", "codely-cowork", "tuanjiecowork"],
    ["vscode", "VS Code", null, "vs-code", "copilot-chat", "vscode-chat"],
    ["vscode-insiders", "VS Code Insiders", null, "vs-code-insiders", "code-insiders"],
    ["vscodium", "VSCodium", null, "codium", "vscodium-chat"],
    ["workbuddy", "WorkBuddy", "library/workbuddy-color.svg", "work-buddy"],
    ["workbuddy-ai", "WorkBuddy AI", "library/workbuddy-color.svg", "workbuddy-intl", "workbuddyai"],
    ["zcode", "ZCode", null, "z-code"],
    ["zed", "Zed", null],
    ["zoo-code", "Zoo Code", null],
  ],
  provider: [
    ...configuredSuppliers.map(([id, name, file, channels, ...aliases]) =>
      [id, name, file, ...new Set([...aliases, ...channels.flat()].filter(value => value !== id && value !== name))]),
    ["302ai", "302.AI", "library/ai302-color.svg"],
    ["aiand", "ai&", null],
    ["aigocode", "AIGoCode", null],
    ["aihubmix", "AiHubMix", "library/aihubmix-color.svg"],
    ["alibaba-token-plan", "Alibaba Cloud Token Plan", "library/bailian-color.svg"],
    ["bedrock", "Amazon Bedrock", "library/bedrock-color.svg"],
    ["bedrock-mantle", "Amazon Bedrock (Mantle)", "library/bedrock-color.svg"],
    ["anthropic", "Anthropic", "library/claude-color.svg"],
    ["azure", "Azure OpenAI", "library/azure-color.svg"],
    ["baidu-qianfan", "Baidu Qianfan", "library/baiducloud-color.svg"],
    ["bailian-decision", "Bailian Decision Model", "library/bailian-color.svg"],
    ["bailian-token-plan", "Bailian Token Plan", "library/bailian-color.svg"],
    ["cherryin", "CherryIN", null],
    ["clinepass", "ClinePass", "library/cline.svg"],
    ["cloudflare-jev", "Cloudflare Workers AI · Jev, Clef", "library/cloudflare-color.svg"],
    ["commandcode", "Command Code", "library/commandcode.svg"],
    ["deepseek", "DeepSeek", "library/deepseek-color.svg"],
    ["fireworks", "Fireworks", "library/fireworks-color.svg"],
    ["fireworks-nexus", "Fireworks Nexus", "library/fireworks-color.svg"],
    ["gmicloud", "GMI Cloud", "library/gmicloud.svg"],
    ["google-vertex", "Google Vertex AI", "library/vertexai-color.svg"],
    ["gpustack", "GPUStack", null],
    ["groq", "Groq", "library/groq.svg"],
    ["huaweicloud", "Huawei Cloud MaaS", "library/huaweicloud-color.svg"],
    ["vercel-jev", "Jev · Vercel AI Gateway", "library/vercel.svg"],
    ["kilo", "Kilo Gateway", null],
    ["moonshot", "Kimi", "library/kimi.svg"],
    ["moonshot-cn", "Kimi (China)", "library/kimi.svg"],
    ["kimi-code", "Kimi Code", "library/kimi.svg"],
    ["kimi-code-cn", "Kimi Code (China)", "library/kimi.svg"],
    ["lmstudio", "LM Studio", "library/lmstudio.svg"],
    ["longcat", "LongCat", "library/longcat.svg"],
    ["minimax", "MiniMax", "library/minimax-color.svg"],
    ["minimax-cn", "MiniMax (China)", "library/minimax-color.svg"],
    ["mistral", "Mistral", "library/mistral-color.svg"],
    ["mlx-serve", "MLX-Serve", null],
    ["modelscope", "ModelScope", "library/modelscope-color.svg"],
    ["nebius", "Nebius Token Factory", "library/nebius.svg"],
    ["newapi", "NewAPI", "newapi-color.svg", "new-api"],
    ["nous", "Nous Portal", "library/nousresearch.svg"],
    ["nvidia", "NVIDIA NIM", "library/nvidia-color.svg"],
    ["ollama", "Ollama", "library/ollama.svg"],
    ["ollama-cloud", "Ollama Cloud", "library/ollama.svg"],
    ["omlx", "oMLX", "library/omlx.svg"],
    ["openai", "OpenAI", "library/openai.svg"],
    ["opencode-go", "OpenCode Go", "library/opencode.svg"],
    ["opencode-zen", "OpenCode Zen", "library/opencode.svg"],
    ["openrouter", "OpenRouter", "library/openrouter.svg"],
    ["pipellm", "PipeLLM", null],
    ["qwen", "Qwen", "library/qwen-color.svg"],
    ["qwen-cn", "Qwen (China)", "library/qwen-color.svg"],
    ["qwencloud", "Qwen Cloud", "library/qwen-color.svg"],
    ["qwencloud-token-plan", "Qwen Cloud Token Plan", "library/qwen-color.svg"],
    ["qwen-decision", "Qwen Decision Model", "library/qwen-color.svg"],
    ["qwen-token-plan", "Qwen Token Plan", "library/qwen-color.svg"],
    ["remote-magpie", "Remote magpie", "library/magpie.svg"],
    ["siliconflow", "SiliconFlow", "library/siliconcloud-color.svg"],
    ["stepfun", "StepFun", "library/stepfun.svg"],
    ["stepfun-cn", "StepFun (China)", "library/stepfun.svg"],
    ["synthetic", "Synthetic", null],
    ["tencent-cloud", "Tencent Cloud", "library/tencentcloud-color.svg"],
    ["together", "Together AI", "library/together-color.svg"],
    ["typesafe", "TypeSafe Jev", null],
    ["vercel", "Vercel AI Gateway", "library/vercel.svg"],
    ["volcengine", "Volcengine Ark", "library/volcengine-color.svg"],
    ["volcengine-decision", "Volcengine Ark Decision", "library/volcengine-color.svg"],
    ["voyage", "Voyage AI", "library/voyage-color.svg"],
    ["xai", "xAI", "library/xai.svg"],
    ["xiaomi", "Xiaomi MiMo", null],
    ["zai", "Z.ai", "library/zai.svg"],
    ["zhipu", "Zhipu GLM", "library/zhipu-color.svg"],
    ["yylx", "鱼鱼连线", null],
  ],
}

const genericNodeIcons = [
  ['terminal', '通用 Agent', 'agent-terminal.svg'], ['gateway', '通用渠道', 'channel-gateway.svg'],
  ['local', '本地服务', 'channel-local.svg'], ['shared', '共用入口', 'shared.svg'],
  ['unknown', '来源未识别', 'unidentified.svg'], ['cube', '立方体', 'prism.svg'],
]
const iconGroups = { agent: 'Agent', provider: '供应商图标', configured: '当前配置渠道', generic: '通用图标' }
const iconEntries = Object.entries({ ...nodeIconRows, generic: genericNodeIcons }).flatMap(([group, rows]) =>
  rows.map(([id, name, file, ...aliases]) => ({ key: `${group}:${id}`, id, name, file, aliases, group })))
const iconsByKey = new Map(iconEntries.map(entry => [entry.key, entry]))
const normalizeIconName = value => value.toLowerCase().replace(/[\s_-]+/g, '')
const iconIdentities = new Map()
for (const entry of iconEntries) {
  for (const value of [entry.id, entry.name, ...entry.aliases]) {
    const key = `${entry.group}:${normalizeIconName(value)}`
    if (!iconIdentities.has(key)) iconIdentities.set(key, entry)
  }
}

// Controlled accents sampled from the local icons, with a neutral fallback.
const iconAccents = new Map([
  ['channels/krill-brand.svg', 'krill'], ['channels/maofei-brand.svg', 'cat'],
  ['channels/a6api-brand.svg', 'teal'], ['newapi-color.svg', 'pink'],
  ['channels/gzgg.svg', 'blue'], ['codex-cloud.svg', 'purple'],
  ['claudecode-color.svg', 'coral'], ['opencode.svg', 'neutral'],
  ['shared.svg', 'purple'], ['custom-preview.svg', 'teal'],
  ['channels/input-brand.svg', 'krill'], ['channels/codekey-brand.svg', 'blue'],
  ['channels/ciii-brand.svg', 'coral'], ['channels/tokeasy-brand.svg', 'teal'],
  ['prism.svg', 'gold'], ['library/gemini-color.svg', 'blue'],
  ['channels/justdowoker.svg', 'gold'], ['channels/pite.svg', 'purple'],
  ['channels/vsllm.svg', 'purple'], ['library/antigravity-color.svg', 'blue'],
  ['agent-terminal.svg', 'purple'], ['channel-gateway.svg', 'teal'], ['channel-local.svg', 'blue'],
])

function nodeIconAccent(file) {
  return iconAccents.get(file) || 'neutral'
}

// A sequence of whole words may appear before, after or between channel labels.
const iconWords = value => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
const supplierIconPhrases = configuredSuppliers.flatMap(([id, name, , , ...aliases]) =>
  [id, name, ...aliases].map(value => {
      const words = iconWords(value)
      return { icon: `provider:${id}`, words, length: words.join('').length }
    }).filter(rule => rule.length >= 4))

function supplierIconMatch(id, name) {
  for (const value of [id, name]) {
    const words = iconWords(value)
    let longest = 0
    const matches = new Set()
    for (const rule of supplierIconPhrases) {
      if (rule.length < longest) continue
      const matched = words.some((_, index) => rule.words.every((word, offset) => words[index + offset] === word))
      if (!matched) continue
      if (rule.length > longest) matches.clear()
      longest = rule.length
      matches.add(rule.icon)
    }
    if (matches.size === 1) return iconsByKey.get([...matches][0])
    if (matches.size > 1) return undefined
  }
}

function iconFile(entry) {
  if (entry.file) return entry.file
  // Distinct letter marks for known names without an imported brand asset.
  const name = entry.name.match(/[\p{Letter}\p{Number}]+/gu) || ['?']
  const monogram = (name.length > 1 ? name[0][0] + name[1][0] : name[0].slice(0, 2)).toUpperCase()
  const hues = entry.group === 'agent' ? ['#5666bc', '#5966a2', '#7559ac'] : ['#286f78', '#3c6d64', '#496988']
  const hue = hues[[...entry.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % hues.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="${hue}"/><text x="12" y="12.5" fill="white" font-size="9" font-weight="700" font-family="system-ui,sans-serif" text-anchor="middle" dominant-baseline="central">${monogram}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function glyphSrc(file) {
  return file.startsWith('data:image/svg+xml,') ? file : `icons/${file}`
}

function defaultNodeIcon(group, id, name = id) {
  const fallback = group === 'agent' ? 'generic:terminal' : 'generic:gateway'
  const supplier = group === 'provider' ? channelsById.get(id)?.supplier : undefined
  return iconsByKey.get(`${group}:${supplier || id}`) || iconIdentities.get(`${group}:${normalizeIconName(id)}`) ||
    iconIdentities.get(`${group}:${normalizeIconName(name)}`) ||
    (group === 'provider' && supplierIconMatch(id, name)) || iconsByKey.get(fallback)
}

function findNodeIcons(group, query) {
  const term = query.trim().toLowerCase()
  const entries = group === 'configured' ? configuredChannels : iconEntries
  return entries.filter(entry => (group === 'all' || group === 'configured' || entry.group === group) &&
    [entry.name, entry.id, entry.supplierName || '', ...entry.aliases].some(name => name.toLowerCase().includes(term)))
}

function nodeIconTile(entry) {
  const tile = document.createElement('span')
  tile.className = 'catalog-tile'
  const image = document.createElement('img')
  image.src = glyphSrc(iconFile(entry))
  image.alt = ''
  image.loading = 'lazy'
  const name = document.createElement('span')
  name.textContent = entry.name
  tile.append(image, name)
  return tile
}
