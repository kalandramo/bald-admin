import { useEffect, useRef } from "react"
import { getDemoWorld } from "@/shared/demo/instance"
import { publishEvents } from "@/shared/events/bus"
import { mergeFeed, resetFeed } from "@/shared/events/feed"
import { useRecentAudit, useSource } from "@/shared/source/queries"

/**
 * 把两种数据源的新审计事件并进事件流：
 * 演示模式直接订阅本地世界；实时模式轮询审计接口，按 id 去重并入。
 * paused 冻结「并入」——暂停期间新事件不进流，恢复后下一次轮询会补上。
 */
export function useFeedSync(paused: boolean): void {
  const source = useSource()
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    resetFeed()
    // 暂停只冻结「并入」；恢复后 demo 世界继续推，live 的下一次轮询会补齐
  }, [source])

  useEffect(() => {
    if (source !== "demo") {
      return
    }
    const world = getDemoWorld()
    world.start()
    // 先垫入世界里的历史事件，再挂订阅——进页面就能看到流，不用等新事件
    publishEvents(mergeFeed(world.recentEvents(30)))
    const unsubscribe = world.subscribe((event) => {
      if (pausedRef.current) {
        return
      }
      publishEvents(mergeFeed([event]))
    })
    return () => {
      unsubscribe()
      world.stop()
    }
  }, [source])

  const recent = useRecentAudit(40, source === "live" && !paused)
  const events = recent.data?.events
  useEffect(() => {
    if (source === "live" && events !== undefined) {
      publishEvents(mergeFeed(events))
    }
  }, [source, events])
}
