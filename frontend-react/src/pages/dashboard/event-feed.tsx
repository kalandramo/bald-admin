import type { AuditEvent } from "@/shared/api/domain"
import { Pause, Play } from "lucide-react"
import { useFeed } from "@/shared/events/feed"
import { useNow } from "@/shared/hooks/use-now"
import { formatTime } from "@/shared/lib/format"
import { actionLabel, categoryLabel, objectLabel } from "@/shared/lib/labels"
import { IconButton } from "@/shared/ui/button"
import { ResultMark } from "@/shared/ui/result-mark"

export interface EventFeedProps {
  readonly paused: boolean
  readonly onTogglePause: () => void
}

/**
 * 事件流：最新事件顶进来。aria-live 保持 off——持续到达的审计不应逐条播报，
 * 需要读历史去审计页；暂停按钮停掉的是「并入」，不是装饰动画。
 */
export function EventFeed({ paused, onTogglePause }: EventFeedProps) {
  const events = useFeed(state => state.events)
  const now = useNow()
  const rate = perMinute(events, now)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 flex-none items-center justify-between gap-3 border-b border-line px-4">
        <p className="num text-xs text-ink-3" aria-label={`事件速率约每分钟 ${rate.toFixed(0)} 条`}>
          {rate.toFixed(0)}
          {" 条/分"}
        </p>
        <IconButton
          onClick={onTogglePause}
          aria-label={paused ? "恢复事件流" : "暂停事件流"}
          className="size-7"
        >
          {paused
            ? <Play className="size-3.5" aria-hidden="true" />
            : <Pause className="size-3.5" aria-hidden="true" />}
        </IconButton>
      </div>

      <div aria-live="off" className="min-h-0 flex-1 overflow-y-auto">
        {events.length === 0
          ? (
              <p className="px-4 py-5 text-sm text-ink-3">
                {paused ? "已暂停——恢复后继续接收" : "等待第一批事件"}
              </p>
            )
          : (
              <ul>
                {events.map(event => <FeedRow key={event.id} event={event} />)}
              </ul>
            )}
      </div>
    </div>
  )
}

function FeedRow({ event }: { readonly event: AuditEvent }) {
  const summary = `${actionLabel(event.action)}${event.object !== ""
    ? ` ${objectLabel(event.object)}`
    : ""}`
  return (
    <li className="feed-row grid grid-cols-[4.2rem_1fr_auto] items-baseline gap-x-3 border-b border-line/60 px-4 py-2 text-sm last:border-b-0">
      <time
        className="num text-xs text-ink-3"
        dateTime={event.time !== null
          ? new Date(event.time).toISOString()
          : undefined}
      >
        {event.time !== null
          ? formatTime(event.time)
          : "—"}
      </time>
      <span className="min-w-0">
        <span className="text-ink">{summary}</span>
        <span className="ml-2 truncate text-xs text-ink-3">
          {event.subject !== ""
            ? event.subject
            : "匿名"}
          {" · "}
          {categoryLabel(event.category)}
        </span>
      </span>
      <ResultMark result={event.result} />
    </li>
  )
}

/** 只按可见流里最近 90 秒的事件估算速率；截断后的流会低估，这是面板角标的自觉边界 */
function perMinute(events: readonly AuditEvent[], now: number): number {
  let recent = 0
  for (const event of events) {
    if (event.time === null) {
      continue
    }
    if (now - event.time <= 90_000) {
      recent += 1
    } else {
      break
    }
  }
  return (recent / 90) * 60
}
