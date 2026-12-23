// 小组件刷新按钮动作：原地复检，不用打开 App
import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { loadCache, runCheck, saveCache } from "./radar"

export const RefreshIntent = AppIntentManager.register({
  name: "RocketRadarRefresh",
  protocol: AppIntentProtocol.AppIntent,
  perform: async (_: undefined) => {
    try {
      const s = await runCheck(false, loadCache())
      saveCache(s)
    } catch (_) {
    } finally {
      Widget.reloadAll()
    }
  },
})
