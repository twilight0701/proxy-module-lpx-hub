# 小火箭 Radar（Scripting 面板）

仿 Loon Radar 的 Shadowrocket 版检测面板，运行在 Scripting App 里。

## 功能
- 出口 IP、地区、城市、ASN、IP 属性（住宅/商宽/机房）、纯净度估算分与风险
- IPv4 / IPv6 出口、DNS A / AAAA（DoH）检查
- 延迟（gstatic 三次取中位）、轻测速（Cloudflare 2MB）
- 流媒体可达性：Netflix、Disney+、Spotify、TikTok、YouTube、Prime
- AI 服务可达性：ChatGPT（trace 实际地区）、Claude、Gemini、DeepSeek、Grok、Perplexity
- 桌面小组件：小/中号摘要，大号完整面板；结果缓存，30 分钟后刷新时自动复检（不含测速）

## 原理与限制
检测请求从 Scripting 发出，经过 Shadowrocket 当前分流规则，每个服务测的是它实际命中的策略出口。结果带 ≈ 的是估算地区；可达只说明服务器应答，不等于登录后解锁；待核多为 403，可能是地区限制或风控。纯净度按 IP 属性估算，不是黑名单实测。

Shadowrocket 不开放流量统计、请求数、内存、策略组读取/切换接口，所以面板里没有 Loon Radar 顶部那排内部统计，也不能在面板里切节点/切模式。

## 安装
1. 把 `shadowrocket-radar.scripting` 分享/打开到 Scripting 导入（或在 Scripting 里新建项目后放入这些文件）。
2. 确保 Shadowrocket 已连接，运行「小火箭 Radar」做一次全量检测。
3. 桌面长按空白处添加 Scripting 小组件，编辑小组件选择「小火箭 Radar」，大号为完整面板。

## v1.2.0（借鉴 Loon Probe / Loon Panel）
- 小组件右上角刷新按钮（AppIntent，原地复检不用打开 App）；点标题跳 Shadowrocket
- 延迟历史采样（24h）：中号组件迷你曲线 + 中位/抖动，主页面完整走势卡 + 失败率
- 快捷指令入口 intent.tsx
- 说明：两个 Loon 参考靠 Loon 的本地 MCP（127.0.0.1:9270）拿流量/内存/策略组；Shadowrocket 官方手册没有 MCP 或等价本地 API，所以内部统计仍拿不到。

## v1.3.0
- 服务只保留 TikTok、YouTube、Spotify、ChatGPT、Gemini
- 中号/小号小组件简化留白：去掉 ASN/DNS/曲线行（主页面仍有），服务单列大行距

## v1.4.0
- iOS 原生质感重做：系统色板、分组卡片、SF 图标、状态胶囊、设置式列表行、等宽数字
- 中号：顶栏状态点+地区胶囊+刷新，出口摘要卡，5 个服务小卡横排

## v2.0.0（按 Shadowrocket-Radar 设计稿）
- Loon Panel 版式：蓝色纸飞机顶栏 + 状态点 + 规则分流胶囊（点开小火箭，不切连接）
- 代理出口 / 国内直连双 IP（直连走 myip.ipip.net，需规则里国内域名直连）+ 延迟分级进度条
- 大号四宫格：出口地区 / 运营商 / 直连归属 / 纯净度；中号为顶栏+双IP+5 服务瓷砖
- YouTube 落地地区用页面 GL 字段实测，ChatGPT 用 trace loc，其余为出口估算

## v2.1.0
- 白底浅色版，底部服务瓷砖缩小，字体收紧一行显示
- 不再显示国内直连 IP，核心行换纯净度；顶栏胶囊为连接开关（shadowrocket://toggle）

## v2.2.0
- 按指定版式：核心行四列（代理出口/纯净度/延迟/节点速率带速率条）
- 底部 Loon 式瓷砖：品牌图标（SF 符号+品牌色）在上，国旗+中文国家在下

## v2.3.0（认可版）
- 中间加粗数值 12pt；底部瓷砖无服务名，Qure Color 图标 11pt + 国旗中文国家 9pt
- 图标源：raw.githubusercontent.com/Koolson/Qure（Gemini 无此图标，用 AI.png）

## v2.4.0
- 左上角小火箭官方图标，标题调浅；延迟/速率数值 10pt、进度条细短
- 底部国家字 6pt 调浅

## v2.4.1
- 修纯净度嵌套 Text 显示 [object Object]；底部瓷砖固定高度+图标占位
- 中号去掉弹性空白，间距均匀分布

## v2.5.0
- 图标内嵌 base64（Qure Color + 官方图标），小组件不再远程加载
- 底部瓷砖按 displaySize 算死宽度撑满，高度 42，中号间距填满

## v2.6.0
- 参考 Loon Panel 比例排版：大标题、统计大数值、瓷砖加高大圆角大图标
