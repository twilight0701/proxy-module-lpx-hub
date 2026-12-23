// 小火箭 Radar 检测逻辑
// 所有请求都从 Scripting 发出，经过 Shadowrocket 当前分流规则，
// 所以每个服务测到的是它在你配置里实际走的那条策略的出口。
// 结果是可达性估算（≈），不等于账号登录后的解锁状态。

export type ServiceState = "ok" | "warn" | "bad" | "unknown"

export interface ServiceResult {
  name: string
  letter: string
  color: string
  state: ServiceState
  label: string
  ms: number | null
}

export interface Snapshot {
  updatedAt: number
  ip: string
  ipv4: string | null
  ipv6: string | null
  countryCode: string
  country: string
  city: string
  asn: string
  org: string
  ipType: string
  ipTypeLabel: string
  score: number
  risk: string
  directIp: string
  directCity: string
  dnsA: boolean
  dnsAAAA: boolean
  latencyMs: number | null
  speedMbps: number | null
  speedAt: number | null
  streaming: ServiceResult[]
  ai: ServiceResult[]
}

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

interface ServiceDef {
  name: string
  letter: string
  color: string
  url: string
  method: string
}

// HEAD 为主，避免把首页整页下下来；个别服务 HEAD 会误报 403，改用 GET。
const STREAMING: ServiceDef[] = [
  { name: "TikTok", letter: "♪", color: "#161823", url: "https://www.tiktok.com/", method: "HEAD" },
  { name: "YouTube", letter: "▶", color: "#FF0000", url: "https://www.youtube.com/premium", method: "GET" },
  { name: "Spotify", letter: "S", color: "#1DB954", url: "https://open.spotify.com/", method: "HEAD" },
]

const AI: ServiceDef[] = [
  { name: "ChatGPT", letter: "◎", color: "#10A37F", url: "https://chatgpt.com/cdn-cgi/trace", method: "GET" },
  { name: "Gemini", letter: "✦", color: "#4285F4", url: "https://gemini.google.com/", method: "HEAD" },
]

async function timedFetch(url: string, init?: any): Promise<{ res: any; ms: number }> {
  const start = Date.now()
  const res = await fetch(url, {
    timeout: 8,
    headers: { "User-Agent": UA },
    ...(init || {}),
  })
  return { res, ms: Date.now() - start }
}

async function checkService(def: ServiceDef, countryCode: string): Promise<ServiceResult> {
  const base = { name: def.name, letter: def.letter, color: def.color }
  try {
    const { res, ms } = await timedFetch(def.url, { method: def.method })
    const status = res.status as number
    if (def.name === "ChatGPT") {
      // trace 里有 loc=XX，是 ChatGPT 实际看到的出口地区
      let loc = countryCode
      try {
        const text = await res.text()
        const m = text.match(/loc=([A-Z]{2})/)
        if (m) loc = m[1]
      } catch (_) {}
      return { ...base, state: "ok", label: `${loc} 可达`, ms }
    }
    if (def.name === "YouTube" && status >= 200 && status < 400) {
      try {
        const text = await res.text()
        const m = text.match(/"GL":"([A-Z]{2})"/) || text.match(/"countryCode":"([A-Z]{2})"/)
        if (m) return { ...base, state: "ok", label: `${m[1]} 可达`, ms }
      } catch (_) {}
    }
    if (status === 403 || status === 451) {
      return { ...base, state: "warn", label: `≈${countryCode} 待核`, ms }
    }
    if (status >= 200 && status < 500) {
      // 404/405 也说明服务器应答了（HEAD 不被支持等），算可达
      return { ...base, state: "ok", label: `≈${countryCode} 可达`, ms }
    }
    return { ...base, state: "warn", label: `≈${countryCode} 待核`, ms }
  } catch (_) {
    return { ...base, state: "bad", label: "不可达", ms: null }
  }
}

async function getIP(version: 4 | 6): Promise<string | null> {
  try {
    const { res } = await timedFetch(`https://api${version}.ipify.org?format=json`)
    const json = await res.json()
    return json && json.ip ? String(json.ip) : null
  } catch (_) {
    return null
  }
}

function purity(type: string, org: string): { score: number; label: string; risk: string } {
  const t = (type || "").toLowerCase()
  const o = (org || "").toLowerCase()
  const hostingWords = ["cloud", "hosting", "datacenter", "data center", "server", "vps", "amazon", "google", "microsoft", "oracle", "digitalocean", "linode", "vultr", "hetzner", "ovh", "alibaba", "tencent"]
  if (t === "residential") return { score: 100, label: "疑似住宅", risk: "低风险" }
  if (t === "isp") return { score: 92, label: "运营商宽带", risk: "低风险" }
  if (t === "business") return { score: 82, label: "疑似商宽", risk: "中低风险" }
  if (t === "hosting" || hostingWords.some(w => o.includes(w))) {
    return { score: 58, label: "机房 IP", risk: "中风险" }
  }
  if (t === "education") return { score: 85, label: "教育网", risk: "中低风险" }
  return { score: 70, label: "属性未知", risk: "中低风险" }
}

async function checkLatency(): Promise<number | null> {
  const samples: number[] = []
  for (let i = 0; i < 3; i++) {
    try {
      const { ms } = await timedFetch("https://www.gstatic.com/generate_204")
      samples.push(ms)
    } catch (_) {}
  }
  if (!samples.length) return null
  samples.sort((a, b) => a - b)
  return samples[Math.floor(samples.length / 2)]
}

async function checkSpeed(): Promise<number | null> {
  try {
    const start = Date.now()
    const res = await fetch("https://speed.cloudflare.com/__down?bytes=2000000", {
      timeout: 20,
      headers: { "User-Agent": UA },
    })
    const buf = await res.arrayBuffer()
    const seconds = (Date.now() - start) / 1000
    if (!buf || !buf.byteLength || seconds <= 0) return null
    return Math.round(((buf.byteLength * 8) / seconds / 1000000) * 10) / 10
  } catch (_) {
    return null
  }
}

async function checkDNS(type: "A" | "AAAA"): Promise<boolean> {
  try {
    const { res } = await timedFetch(
      `https://cloudflare-dns.com/dns-query?name=example.com&type=${type}`,
      { headers: { "User-Agent": UA, accept: "application/dns-json" } }
    )
    const json = await res.json()
    return !!(json && Array.isArray(json.Answer) && json.Answer.length)
  } catch (_) {
    return false
  }
}

async function checkDirect(): Promise<{ ip: string; city: string }> {
  try {
    const { res } = await timedFetch("https://myip.ipip.net/json")
    const json = await res.json()
    const loc = (json && json.data && json.data.location) || []
    return { ip: (json && json.data && json.data.ip) || "未知", city: loc[2] || loc[1] || loc[0] || "直连" }
  } catch (_) {
    return { ip: "获取失败", city: "直连异常" }
  }
}

export async function runCheck(full: boolean, previous?: Snapshot | null): Promise<Snapshot> {
  const [ipv4, ipv6] = await Promise.all([getIP(4), getIP(6)])
  const ip = ipv4 || ipv6 || ""

  let info: any = {}
  if (ip) {
    try {
      const { res } = await timedFetch(`https://ipwho.is/${ip}`)
      info = await res.json()
    } catch (_) {}
  }
  const conn = info.connection || {}
  const countryCode = info.country_code || "--"
  const p = purity(conn.type || "", conn.org || conn.isp || "")

  const [streaming, ai, latencyMs, dnsA, dnsAAAA, direct] = await Promise.all([
    Promise.all(STREAMING.map(d => checkService(d, countryCode))),
    Promise.all(AI.map(d => checkService(d, countryCode))),
    checkLatency(),
    full ? checkDNS("A") : Promise.resolve(previous?.dnsA ?? false),
    full ? checkDNS("AAAA") : Promise.resolve(previous?.dnsAAAA ?? false),
    checkDirect(),
  ])

  let speedMbps = previous?.speedMbps ?? null
  let speedAt = previous?.speedAt ?? null
  if (full) {
    const s = await checkSpeed()
    if (s != null) {
      speedMbps = s
      speedAt = Date.now()
    }
  }

  return {
    updatedAt: Date.now(),
    ip,
    ipv4,
    ipv6,
    countryCode,
    country: info.country || "",
    city: info.city || "",
    asn: conn.asn ? `AS${conn.asn}` : "--",
    org: conn.org || conn.isp || "",
    ipType: conn.type || "",
    ipTypeLabel: p.label,
    score: p.score,
    risk: p.risk,
    directIp: direct.ip,
    directCity: direct.city,
    dnsA,
    dnsAAAA,
    latencyMs,
    speedMbps,
    speedAt,
    streaming,
    ai,
  }
}

const CACHE_KEY = "rocket-radar-snapshot-v1"

export function loadCache(): Snapshot | null {
  try {
    return Storage.get<Snapshot>(CACHE_KEY) || null
  } catch (_) {
    return null
  }
}

export function saveCache(s: Snapshot) {
  try {
    Storage.set(CACHE_KEY, s)
  } catch (_) {}
  appendSample(s)
}

export function timeText(ts: number | null): string {
  if (!ts) return "--:--"
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  return `${hh}:${mm}`
}

export function flagEmoji(code: string): string {
  if (!code || code.length !== 2) return "🌐"
  return String.fromCodePoint(...[...code.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65))
}

// ---- 延迟历史采样（借鉴 Loon Probe 的曲线/统计思路）----
export interface Sample {
  t: number
  ms: number | null
  ok: number
  score: number
}

const HISTORY_KEY = "rocket-radar-history-v1"
const HISTORY_MAX = 240
const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000

export function loadHistory(): Sample[] {
  try {
    const h = Storage.get<Sample[]>(HISTORY_KEY)
    return Array.isArray(h) ? h : []
  } catch (_) {
    return []
  }
}

export function appendSample(s: Snapshot): Sample[] {
  const now = Date.now()
  const ok = [...s.streaming, ...s.ai].filter(i => i.state === "ok").length
  const history = loadHistory().filter(p => now - p.t < HISTORY_WINDOW_MS)
  history.push({ t: now, ms: s.latencyMs, ok, score: s.score })
  const trimmed = history.slice(-HISTORY_MAX)
  try {
    Storage.set(HISTORY_KEY, trimmed)
  } catch (_) {}
  return trimmed
}

export interface HistoryStats {
  count: number
  median: number | null
  jitter: number | null
  failureRate: number | null
}

export function historyStats(history: Sample[]): HistoryStats {
  const values = history.map(p => p.ms).filter((v): v is number => v != null)
  const failed = history.length - values.length
  let median: number | null = null
  let jitter: number | null = null
  if (values.length) {
    const sorted = [...values].sort((a, b) => a - b)
    median = sorted[Math.floor(sorted.length / 2)]
  }
  if (values.length > 1) {
    let sum = 0
    for (let i = 1; i < values.length; i++) sum += Math.abs(values[i] - values[i - 1])
    jitter = Math.round(sum / (values.length - 1))
  }
  return {
    count: history.length,
    median,
    jitter,
    failureRate: history.length ? failed / history.length : null,
  }
}
