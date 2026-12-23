// 快捷指令入口：采样一次并刷新小组件
import { Script, Widget } from "scripting"
import { loadCache, runCheck, saveCache } from "./radar"

async function main() {
  try {
    const s = await runCheck(false, loadCache())
    saveCache(s)
    Widget.reloadAll()
    Script.exit("小火箭 Radar 采样完成")
  } catch (e) {
    Script.exit("小火箭 Radar: " + String(e))
  }
}

void main()
