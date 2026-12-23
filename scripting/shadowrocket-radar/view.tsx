import { Capsule, Divider, HStack, Image, PathShape, RoundedRectangle, Spacer, Text, VStack } from "scripting"
import type { Sample, ServiceResult, Snapshot } from "./radar"
import { flagEmoji, historyStats, timeText } from "./radar"

// iOS 原生色板（跟随系统深浅色）
export const C = {
  page: "#FFFFFF" as any,
  card: "#F2F2F7" as any,
  panel: "#FFFFFF" as any,
  chip: "#E9E9EB" as any,
  text: "#1C1C1E" as any,
  sub: "#6E6E73" as any,
  faint: "#AEAEB2" as any,
  blue: "#007AFF",
  green: "#34C759",
  orange: "#FF9500",
  red: "#FF3B30",
  purple: "#AF52DE",
  teal: "#32ADE6",
}

export function stateColor(state: string): string {
  if (state === "ok") return C.green
  if (state === "warn") return C.orange
  if (state === "bad") return C.red
  return C.faint as any
}

export function scoreColor(score: number): string {
  return score >= 85 ? C.green : score >= 70 ? C.orange : C.red
}

const textStyle = { lineLimit: 1, minScaleFactor: 0.7 } as any

/** 服务图标块 */
export function ServiceIcon(props: { item: ServiceResult; size?: number }) {
  const size = props.size ?? 28
  return (
    <VStack
      frame={{ width: size, height: size, alignment: "center" }}
      background={<RoundedRectangle cornerRadius={size * 0.28} style="continuous" fill={props.item.color as any} />}
    >
      <Text font={size * 0.46} bold foregroundStyle="#FFFFFF">{props.item.letter}</Text>
    </VStack>
  )
}

/** 状态胶囊：≈US 可达 */
export function StatusPill(props: { item: ServiceResult }) {
  const color = stateColor(props.item.state)
  return (
    <HStack
      spacing={4}
      padding={{ horizontal: 7, vertical: 3 }}
      background={<Capsule fill={"#E9E9EB" as any} />}
    >
      <Image systemName="circle.fill" font={6} foregroundStyle={color as any} />
      <Text font={11} fontWeight="semibold" foregroundStyle={color as any} {...textStyle}>
        {props.item.label}
      </Text>
    </HStack>
  )
}

/** iOS 设置式列表行 */
export function ServiceRow(props: { item: ServiceResult; last?: boolean }) {
  return (
    <VStack spacing={0}>
      <HStack spacing={10} padding={{ horizontal: 12, vertical: 8 }}>
        <ServiceIcon item={props.item} size={28} />
        <Text font={15} foregroundStyle={C.text} {...textStyle}>{props.item.name}</Text>
        <Spacer minLength={0} />
        <StatusPill item={props.item} />
      </HStack>
      {props.last ? null : (
        <HStack padding={{ leading: 50 }}>
          <Divider />
        </HStack>
      )}
    </VStack>
  )
}

export function ServiceCell(props: { item: ServiceResult; width?: number }) {
  return (
    <HStack
      spacing={8}
      padding={{ horizontal: 10, vertical: 8 }}
      frame={props.width ? { width: props.width, alignment: "leading" } : { maxWidth: "infinity", alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={12} style="continuous" fill={C.chip} />}
    >
      <ServiceIcon item={props.item} size={26} />
      <VStack alignment="leading" spacing={1}>
        <Text font={13} fontWeight="semibold" foregroundStyle={C.text} {...textStyle}>{props.item.name}</Text>
        <Text font={11} foregroundStyle={stateColor(props.item.state) as any} {...textStyle}>{props.item.label}</Text>
      </VStack>
    </HStack>
  )
}

export function ServiceGrid(props: { title: string; icon: string; items: ServiceResult[]; width: number }) {
  const ok = props.items.filter(i => i.state === "ok").length
  return (
    <VStack alignment="leading" spacing={6} frame={{ width: props.width, alignment: "leading" }}>
      <HStack spacing={5} padding={{ horizontal: 4 }}>
        <Text font={12} fontWeight="semibold" foregroundStyle={C.sub}>{props.title}</Text>
        <Spacer minLength={0} />
        <Text font={11} foregroundStyle={C.faint}>{ok}/{props.items.length} 可达</Text>
      </HStack>
      <VStack
        spacing={0}
        frame={{ width: props.width, alignment: "leading" }}
        background={<RoundedRectangle cornerRadius={16} style="continuous" fill={C.card} />}
      >
        {props.items.map((item, idx) => (
          <ServiceRow key={item.name} item={item} last={idx === props.items.length - 1} />
        ))}
      </VStack>
    </VStack>
  )
}

function Metric(props: { label: string; value: string; color: string }) {
  return (
    <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "trailing" }}>
      <Text font={11} foregroundStyle={C.sub}>{props.label}</Text>
      <Text
        font={15}
        fontWeight="semibold"
        monospacedDigit
        foregroundStyle={props.color as any}
        frame={{ width: 86, alignment: "trailing" }}
        {...textStyle}
      >
        {props.value}
      </Text>
    </HStack>
  )
}

/** 出口摘要卡：左地区/IP，右纯净度/延迟/测速 */
export function IpCard(props: { s: Snapshot; width: number }) {
  const s = props.s
  return (
    <HStack
      spacing={12}
      padding={14}
      frame={{ width: props.width, alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={18} style="continuous" fill={C.card} />}
    >
      <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font={11} foregroundStyle={C.sub}>当前出口</Text>
        <Text font={20} fontWeight="semibold" foregroundStyle={C.text} {...textStyle}>
          {flagEmoji(s.countryCode)} {s.countryCode} {s.city}
        </Text>
        <Text font={12} monospacedDigit foregroundStyle={C.sub} {...textStyle}>
          {s.ip || "无出口 IP"}
        </Text>
        <Text font={11} foregroundStyle={C.faint} {...textStyle}>
          {s.asn} · {s.org}
        </Text>
      </VStack>
      <VStack alignment="trailing" spacing={5}>
        <Metric label="纯净度" value={`${s.score} · ${s.ipTypeLabel}`} color={scoreColor(s.score)} />
        <Metric label="延迟" value={s.latencyMs != null ? `${s.latencyMs} ms` : "—"} color={C.green} />
        <Metric label="测速" value={s.speedMbps != null ? `${s.speedMbps} Mbps` : "—"} color={C.blue} />
      </VStack>
    </HStack>
  )
}

export function SpeedCard(props: { s: Snapshot; width: number }) {
  const s = props.s
  const stats = [
    { icon: "network", label: "DNS A / AAAA", value: `${s.dnsA ? "✓" : "✗"} / ${s.dnsAAAA ? "✓" : "✗"}`, color: C.blue },
    { icon: "globe", label: "IPv6 出口", value: s.ipv6 ? "有" : "无", color: C.teal },
    { icon: "shield.lefthalf.filled", label: "估算风险", value: s.risk, color: scoreColor(s.score) },
    { icon: "arrow.up.circle.fill", label: "国内直连", value: s.directCity || "—", color: C.orange },
  ]
  return (
    <HStack
      spacing={6}
      padding={{ horizontal: 10, vertical: 10 }}
      frame={{ width: props.width, alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={16} style="continuous" fill={C.card} />}
    >
      {stats.map(st => (
        <VStack key={st.label} alignment="center" spacing={3} frame={{ maxWidth: "infinity" }}>
          <HStack spacing={3}>
            <Image systemName={st.icon} font={10} foregroundStyle={st.color as any} />
            <Text font={10} foregroundStyle={C.sub} {...textStyle}>{st.label}</Text>
          </HStack>
          <Text font={14} fontWeight="semibold" monospacedDigit foregroundStyle={C.text} {...textStyle}>
            {st.value}
          </Text>
        </VStack>
      ))}
    </HStack>
  )
}

export function BottomBar(props: { s: Snapshot; width: number }) {
  return <SpeedCard s={props.s} width={props.width} />
}

/** 延迟历史曲线（24h 采样） */
export function Sparkline(props: { history: Sample[]; width: number; height: number }) {
  const points = props.history.filter(p => p.ms != null) as { t: number; ms: number }[]
  if (points.length < 2) {
    return (
      <VStack frame={{ width: props.width, height: props.height, alignment: "center" }}>
        <Text font={11} foregroundStyle={C.faint}>采样积累中，刷新几次后出曲线</Text>
      </VStack>
    )
  }
  const min = Math.min(...points.map(p => p.ms))
  const max = Math.max(...points.map(p => p.ms))
  const span = Math.max(50, max - min)
  const t0 = points[0].t
  const tSpan = Math.max(1, points[points.length - 1].t - t0)
  return (
    <PathShape
      frame={{ width: props.width, height: props.height }}
      fill="clear"
      stroke={{ shapeStyle: C.blue, strokeStyle: { lineWidth: 1.6, lineCap: "round", lineJoin: "round" } }}
      draw={(path: any, size: any) => {
        points.forEach((p, i) => {
          const x = 2 + ((p.t - t0) / tSpan) * (size.width - 4)
          const y = 3 + (1 - (p.ms - min) / span) * (size.height - 6)
          if (i === 0) path.move({ x, y })
          else path.addLine({ x, y })
        })
      }}
    />
  )
}

export function HistoryCard(props: { history: Sample[]; width: number }) {
  const st = historyStats(props.history)
  return (
    <VStack
      alignment="leading"
      spacing={8}
      padding={14}
      frame={{ width: props.width, alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={18} style="continuous" fill={C.card} />}
    >
      <HStack frame={{ width: props.width - 28 }}>
        <Text font={13} fontWeight="semibold" foregroundStyle={C.text}>延迟走势</Text>
        <Text font={11} foregroundStyle={C.faint}> 24h</Text>
        <Spacer minLength={0} />
        <Text font={11} monospacedDigit foregroundStyle={C.sub} {...textStyle}>
          中位 {st.median != null ? `${st.median}ms` : "—"} · 抖动 {st.jitter != null ? `${st.jitter}ms` : "—"} · 失败 {st.failureRate != null ? `${Math.round(st.failureRate * 100)}%` : "—"}
        </Text>
      </HStack>
      <Sparkline history={props.history} width={props.width - 28} height={54} />
    </VStack>
  )
}
