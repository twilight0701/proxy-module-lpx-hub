import { Button, Capsule, HStack, Image, Navigation, ProgressView, Script, ScrollView, Spacer, Text, VStack, Widget, useEffect, useState } from "scripting"
import type { Snapshot } from "./radar"
import { flagEmoji, loadCache, loadHistory, runCheck, saveCache, timeText } from "./radar"
import { BottomBar, C, HistoryCard, IpCard, ServiceGrid } from "./view"

function Panel() {
  const [snap, setSnap] = useState<Snapshot | null>(loadCache())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  async function refresh() {
    if (loading) return
    setLoading(true)
    setError("")
    try {
      const s = await runCheck(true, snap)
      saveCache(s)
      setSnap(s)
      try {
        Widget.reloadAll()
      } catch (_) {}
    } catch (e) {
      setError("检测失败，检查小火箭是否已连接后重试")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  const width = 350

  return (
    <ScrollView background={C.page} scrollContentBackground="hidden" navigationContainerBackground={C.page}>
      <VStack alignment="leading" spacing={14} padding={16} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <HStack spacing={7} frame={{ width }}>
          <Image systemName="waveform.path.ecg" font={19} foregroundStyle={C.blue as any} />
          <Text font={22} bold foregroundStyle={C.text}>Rocket Radar</Text>
          <Image systemName="circle.fill" font={7} foregroundStyle={(snap ? C.green : C.orange) as any} />
          <Spacer minLength={0} />
          {snap ? (
            <Text
              font={12}
              fontWeight="semibold"
              foregroundStyle={C.blue as any}
              padding={{ horizontal: 9, vertical: 4 }}
              background={<Capsule fill={C.card} />}
            >
              {flagEmoji(snap.countryCode)} {snap.countryCode} {snap.city}
            </Text>
          ) : null}
        </HStack>

        <HStack spacing={8} frame={{ width }}>
          <Text font={12} foregroundStyle={C.sub}>
            {snap ? `更新于 ${timeText(snap.updatedAt)}` : "尚未检测"}
          </Text>
          <Spacer minLength={0} />
          <Button action={refresh} buttonStyle="plain">
            <HStack
              spacing={5}
              padding={{ horizontal: 12, vertical: 6 }}
              background={<Capsule fill={C.blue as any} />}
            >
              <Image systemName="arrow.clockwise" font={12} fontWeight="semibold" foregroundStyle="#FFFFFF" />
              <Text font={13} fontWeight="semibold" foregroundStyle="#FFFFFF">
                {loading ? "检测中…" : "重新检测"}
              </Text>
            </HStack>
          </Button>
        </HStack>

        {loading && !snap ? (
          <VStack alignment="center" spacing={10} padding={30} frame={{ width }}>
            <ProgressView />
            <Text font={13} foregroundStyle={C.sub}>正在检测出口 IP 与服务可达性…</Text>
          </VStack>
        ) : null}

        {error ? (
          <Text font={13} foregroundStyle={C.red as any} padding={10}>{error}</Text>
        ) : null}

        {snap ? (
          <VStack alignment="leading" spacing={14}>
            <IpCard s={snap} width={width} />
            <ServiceGrid title="服务" icon="" items={[...snap.streaming, ...snap.ai]} width={width} />
            <HistoryCard history={loadHistory()} width={width} />
            <BottomBar s={snap} width={width} />
            <Text font={11} foregroundStyle={C.faint} padding={{ horizontal: 4 }}>
              检测请求从 Scripting 发出，走小火箭当前分流规则，每个服务测的是它实际命中的策略出口。≈ 为估算地区，可达不等于登录后解锁；待核多为 403。纯净度按 IP 属性估算。小火箭不开放流量、内存和策略组接口，所以没有内部统计，也不能在面板里切节点。
            </Text>
          </VStack>
        ) : null}
      </VStack>
    </ScrollView>
  )
}

async function run() {
  await Navigation.present(<Panel />)
  Script.exit()
}

run()
