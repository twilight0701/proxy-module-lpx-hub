import { Button, Capsule, Circle, HStack, Image, Link, RoundedRectangle, Spacer, Text, VStack, Widget, ZStack } from "scripting"
import { RefreshIntent } from "./app_intents"
import type { ServiceResult, Snapshot } from "./radar"
import { flagEmoji, loadCache, loadHistory, runCheck, saveCache, timeText } from "./radar"
import { BottomBar, C, HistoryCard, IpCard, ServiceGrid, ServiceIcon, scoreColor, stateColor } from "./view"

const RELOAD_AFTER_MS = 30 * 60 * 1000
const STALE_MS = 30 * 60 * 1000

function present(node: any) {
  Widget.present(node, {
    reloadPolicy: { policy: "after", date: new Date(Date.now() + RELOAD_AFTER_MS) },
  })
}

function latencyMeta(ms: number | null) {
  if (ms == null) return { color: C.red, label: "超时", ratio: 0.08 }
  if (ms <= 150) return { color: C.green, label: "极速", ratio: 0.9 }
  if (ms <= 350) return { color: C.blue, label: "良好", ratio: 0.62 }
  if (ms <= 700) return { color: C.orange, label: "偏高", ratio: 0.38 }
  return { color: C.red, label: "很慢", ratio: 0.18 }
}

function Header(props: { s: Snapshot | null; compact?: boolean }) {
  const s = props.s
  return (
    <HStack spacing={7}>
      <Image
        imageUrl="https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/78/ee/a1/78eea1a5-a35f-b539-eecc-bfa4fcc81449/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/100x100bb.jpg"
        resizable
        scaleToFit
        frame={{ width: 25, height: 25 }}
        clipShape={{ type: "rect", cornerRadius: 6 }}
      />
      <HStack spacing={5}>
        <Text font={14} fontWeight="semibold" foregroundStyle={"rgba(0,0,0,0.48)" as any} lineLimit={1}>{props.compact ? "Radar" : "Shadowrocket"}</Text>
        <Circle fill={(s ? C.green : C.red) as any} frame={{ width: 7, height: 7 }} />
      </HStack>
      <Spacer minLength={0} />
      <Text font={10} monospacedDigit foregroundStyle={C.sub}>{s ? `${timeText(s.updatedAt)} 更新` : "—"}</Text>
      <Button intent={RefreshIntent(undefined)} buttonStyle="plain">
        <Image
          systemName="arrow.clockwise"
          font={11}
          fontWeight="semibold"
          foregroundStyle={C.blue as any}
          frame={{ width: 21, height: 21 }}
          background={<Capsule fill={C.chip} />}
        />
      </Button>
      {props.compact ? null : (
        <Link url="shadowrocket://toggle">
          <HStack
            spacing={3}
            padding={{ horizontal: 8, vertical: 4 }}
            background={<Capsule fill={C.blue as any} />}
          >
            <Image systemName="power" font={10} fontWeight="semibold" foregroundStyle="#FFFFFF" />
            <Text font={10} fontWeight="semibold" foregroundStyle="#FFFFFF">开关</Text>
            <Image systemName="chevron.right" font={9} foregroundStyle="#FFFFFF" />
          </HStack>
        </Link>
      )}
    </HStack>
  )
}

function CoreRow(props: { s: Snapshot }) {
  const s = props.s
  const meta = latencyMeta(s.latencyMs)
  return (
    <HStack alignment="center" spacing={9}>
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <HStack spacing={4}>
          <Image systemName="arrow.down.circle.fill" font={11} foregroundStyle={C.green as any} />
          <Text font={9} foregroundStyle={C.sub}>代理出口 · {flagEmoji(s.countryCode)} {s.countryCode} {s.city}</Text>
        </HStack>
        <Text font={12} bold monospacedDigit foregroundStyle={C.text} lineLimit={1} minScaleFactor={0.7}>
          {s.ip || "未连接"}
        </Text>
      </VStack>
      <VStack alignment="leading" spacing={2} frame={{ width: 50, alignment: "leading" }}>
        <HStack spacing={3}>
          <Image systemName="shield.checkered" font={10} foregroundStyle={scoreColor(s.score) as any} />
          <Text font={9} foregroundStyle={C.sub}>纯净度</Text>
        </HStack>
        <HStack alignment="bottom" spacing={3}>
          <Text font={12} bold monospacedDigit foregroundStyle={scoreColor(s.score) as any} lineLimit={1}>
            {`${s.score}`}
          </Text>
          <Text font={8} foregroundStyle={C.sub} lineLimit={1}>{s.ipTypeLabel}</Text>
        </HStack>
      </VStack>
      <VStack alignment="leading" spacing={3} frame={{ width: 58, alignment: "leading" }}>
        <HStack spacing={3}>
          <Image systemName="bolt.fill" font={10} foregroundStyle={meta.color as any} />
          <Text font={9} foregroundStyle={C.sub}>延迟 {meta.label}</Text>
        </HStack>
        <Text font={10} bold monospacedDigit foregroundStyle={C.text} lineLimit={1}>
          {s.latencyMs != null ? `${s.latencyMs} ms` : "超时"}
        </Text>
        <ZStack alignment="leading" frame={{ height: 3 }}>
          <RoundedRectangle cornerRadius={2} fill={C.chip} frame={{ width: 52, height: 3 }} />
          <RoundedRectangle cornerRadius={2} fill={meta.color as any} frame={{ width: Math.round(52 * meta.ratio), height: 3 }} />
        </ZStack>
      </VStack>
      <VStack alignment="leading" spacing={3} frame={{ width: 56, alignment: "leading" }}>
        <HStack spacing={3}>
          <Image systemName="gauge.with.dots.needle.50percent" font={10} foregroundStyle={C.blue as any} />
          <Text font={9} foregroundStyle={C.sub}>节点速率</Text>
        </HStack>
        <Text font={10} bold monospacedDigit foregroundStyle={C.blue as any} lineLimit={1} minScaleFactor={0.75}>
          {s.speedMbps != null ? `${s.speedMbps} Mbps` : "— Mbps"}
        </Text>
        <ZStack alignment="leading" frame={{ height: 3 }}>
          <RoundedRectangle cornerRadius={2} fill={C.chip} frame={{ width: 50, height: 3 }} />
          <RoundedRectangle cornerRadius={2} fill={C.blue as any} frame={{ width: Math.round(50 * Math.min(1, (s.speedMbps ?? 0) / 50)), height: 3 }} />
        </ZStack>
      </VStack>
    </HStack>
  )
}

function InfoTile(props: { icon: string; color: string; title: string; value: string; valueColor?: string }) {
  return (
    <VStack
      alignment="leading"
      spacing={5}
      padding={{ horizontal: 10, vertical: 8 }}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={14} style="continuous" fill={C.card} />}
    >
      <HStack spacing={4}>
        <Image systemName={props.icon} font={12} foregroundStyle={props.color as any} />
        <Text font={11} foregroundStyle={C.sub} lineLimit={1}>{props.title}</Text>
      </HStack>
      <Text
        font={12}
        fontWeight="semibold"
        foregroundStyle={(props.valueColor || C.text) as any}
        lineLimit={1}
        minScaleFactor={0.75}
      >
        {props.value}
      </Text>
    </VStack>
  )
}

const REGION_CN: Record<string, string> = {
  US: "美国", HK: "香港", TW: "台湾", JP: "日本", SG: "新加坡", KR: "韩国",
  GB: "英国", DE: "德国", FR: "法国", CA: "加拿大", AU: "澳大利亚",
  NL: "荷兰", CN: "中国", MY: "马来西亚", IN: "印度", BR: "巴西",
}

function countryText(item: ServiceResult): string {
  if (item.state === "bad") return "不可达"
  if (item.state === "warn") return "待核"
  const m = item.label.match(/([A-Z]{2})/)
  const code = m ? m[1] : ""
  return code ? `${flagEmoji(code)} ${REGION_CN[code] || code}` : item.label
}

/** 品牌图标：SF 符号 + 品牌色 */
function BrandIcon(props: { item: ServiceResult }) {
  const item = props.item
  const symbol =
    item.name === "TikTok" ? "music.note" :
    item.name === "YouTube" ? "play.fill" :
    item.name === "Gemini" ? "sparkles" : null
  return (
    <VStack
      frame={{ width: 14, height: 14, alignment: "center" }}
      background={<RoundedRectangle cornerRadius={item.name === "Spotify" ? 7 : 4} style="continuous" fill={item.color as any} />}
    >
      {symbol ? (
        <Image systemName={symbol} font={8} fontWeight="semibold" foregroundStyle="#FFFFFF" />
      ) : (
        <Text font={8} bold foregroundStyle="#FFFFFF">{item.letter}</Text>
      )}
    </VStack>
  )
}

const QURE = "https://raw.githubusercontent.com/Koolson/Qure/master/IconSet/Color"
const ICON_FILE: Record<string, string> = {
  TikTok: "TikTok.png",
  YouTube: "YouTube.png",
  Spotify: "Spotify.png",
  ChatGPT: "ChatGPT.png",
  Gemini: "AI.png",
}

function ServiceTile(props: { item: ServiceResult }) {
  const item = props.item
  return (
    <VStack
      alignment="leading"
      spacing={3}
      padding={{ horizontal: 7, vertical: 5 }}
      frame={{ maxWidth: "infinity", height: 36, alignment: "leading" }}
      background={<RoundedRectangle cornerRadius={10} style="continuous" fill={C.card} />}
    >
      <Image
        imageUrl={`${QURE}/${ICON_FILE[item.name] || "AI.png"}`}
        resizable
        scaleToFit
        frame={{ width: 11, height: 11 }}
        placeholder={
          <VStack frame={{ width: 11, height: 11, alignment: "center" }}>
            <Text font={8} bold foregroundStyle={item.color as any}>{item.letter}</Text>
          </VStack>
        }
      />
      <Text
        font={6}
        fontWeight="semibold"
        foregroundStyle={(item.state === "ok" ? "rgba(60,60,67,0.55)" : stateColor(item.state)) as any}
        lineLimit={1}
        minScaleFactor={0.8}
      >
        {countryText(item)}
      </Text>
    </VStack>
  )
}

function EmptyView() {
  return (
    <VStack alignment="leading" spacing={8} padding={14} frame={{ maxWidth: "infinity", maxHeight: "infinity", alignment: "topLeading" }}>
      <Header s={null} compact />
      <Spacer minLength={0} />
      <Text font={13} foregroundStyle={C.sub}>打开 Scripting 运行一次完成检测</Text>
      <Spacer minLength={0} />
    </VStack>
  )
}

function SmallView(props: { s: Snapshot }) {
  const s = props.s
  const all = [...s.streaming, ...s.ai]
  const okCount = all.filter(i => i.state === "ok").length
  return (
    <VStack
      alignment="leading"
      spacing={8}
      padding={{ top: 9, bottom: 11, leading: 12, trailing: 12 }}
      frame={{ width: Widget.displaySize.width, height: Widget.displaySize.height, alignment: "topLeading" }}
      background="#FFFFFF"
    >
      <Header s={s} compact />
      <VStack alignment="leading" spacing={3}>
        <Text font={9} foregroundStyle={C.sub}>代理出口</Text>
        <Text font={16} bold foregroundStyle={C.text} lineLimit={1} minScaleFactor={0.7}>
          {flagEmoji(s.countryCode)} {s.countryCode} {s.city}
        </Text>
        <Text font={11} monospacedDigit foregroundStyle={C.sub} lineLimit={1}>{s.ip}</Text>
      </VStack>
      <HStack spacing={12}>
        <VStack alignment="leading" spacing={0}>
          <Text font={18} bold monospacedDigit foregroundStyle={scoreColor(s.score) as any}>{s.score}</Text>
          <Text font={9} foregroundStyle={C.sub}>纯净度</Text>
        </VStack>
        <VStack alignment="leading" spacing={0}>
          <Text font={18} bold monospacedDigit foregroundStyle={latencyMeta(s.latencyMs).color as any}>
            {s.latencyMs != null ? `${s.latencyMs}` : "—"}
          </Text>
          <Text font={9} foregroundStyle={C.sub}>延迟 ms</Text>
        </VStack>
        <VStack alignment="leading" spacing={0}>
          <Text font={18} bold monospacedDigit foregroundStyle={C.text}>{okCount}/{all.length}</Text>
          <Text font={9} foregroundStyle={C.sub}>服务可达</Text>
        </VStack>
      </HStack>
      <HStack spacing={6}>
        {all.map(item => (
          <VStack
            key={item.name}
            spacing={2}
            padding={{ vertical: 5 }}
            frame={{ maxWidth: "infinity", alignment: "center" }}
            background={<RoundedRectangle cornerRadius={10} style="continuous" fill={C.card} />}
          >
            <ServiceIcon item={item} size={20} />
            <Image systemName="circle.fill" font={5} foregroundStyle={stateColor(item.state) as any} />
          </VStack>
        ))}
      </HStack>
    </VStack>
  )
}

function MediumView(props: { s: Snapshot }) {
  const s = props.s
  const all = [...s.streaming, ...s.ai]
  return (
    <VStack
      alignment="leading"
      spacing={13}
      padding={{ top: 13, bottom: 13, leading: 12, trailing: 12 }}
      frame={{ width: Widget.displaySize.width, height: Widget.displaySize.height, alignment: "topLeading" }}
      background="#FFFFFF"
    >
      <Header s={s} />
      <CoreRow s={s} />
      <HStack spacing={7}>
        {all.map(item => (
          <ServiceTile key={item.name} item={item} />
        ))}
      </HStack>
    </VStack>
  )
}

function LargeView(props: { s: Snapshot }) {
  const s = props.s
  const width = Widget.displaySize.width - 28
  const all = [...s.streaming, ...s.ai]
  return (
    <VStack
      alignment="leading"
      spacing={9}
      padding={{ top: 9, bottom: 12, leading: 14, trailing: 14 }}
      frame={{ width: Widget.displaySize.width, height: Widget.displaySize.height, alignment: "topLeading" }}
      background="#FFFFFF"
    >
      <Header s={s} />
      <CoreRow s={s} />
      <HStack spacing={8}>
        <InfoTile icon="globe" color={C.green} title="出口地区" value={`${flagEmoji(s.countryCode)} ${s.countryCode} ${s.city}`} />
        <InfoTile icon="building.2.fill" color={C.blue} title="运营商" value={s.org || s.asn} />
        <InfoTile icon="location.fill" color={C.purple} title="直连归属" value={s.directCity || "—"} />
        <InfoTile icon="gauge.with.dots.needle.50percent" color={C.blue} title="测速" value={s.speedMbps != null ? `${s.speedMbps} Mbps` : "主页面测"} />
      </HStack>
      <HStack spacing={7}>
        {all.map(item => (
          <ServiceTile key={item.name} item={item} />
        ))}
      </HStack>
      <HistoryCard history={loadHistory()} width={width} />
      <BottomBar s={s} width={width} />
    </VStack>
  )
}

async function run() {
  let snap = loadCache()
  const stale = !snap || Date.now() - snap.updatedAt > STALE_MS
  if (stale) {
    try {
      const fresh = await Promise.race([
        runCheck(false, snap),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 15000)),
      ])
      if (fresh) {
        snap = fresh as Snapshot
        saveCache(snap)
      }
    } catch (_) {}
  }

  if (!snap) {
    present(<EmptyView />)
    return
  }
  const family = Widget.family
  if (family === "systemMedium") {
    present(<MediumView s={snap} />)
  } else if (family === "systemLarge" || family === "systemExtraLarge" || family === "systemExtraLargePortrait") {
    present(<LargeView s={snap} />)
  } else {
    present(<SmallView s={snap} />)
  }
}

run()
