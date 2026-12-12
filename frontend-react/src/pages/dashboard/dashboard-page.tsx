import type { DistributionItem, TrendPoint } from "@/shared/api/domain"
import { useEffect, useState } from "react"
import { useShouldAnimate } from "@/shared/hooks/use-motion"
import { useLoginStatus, useLoginTrend, useOperationActions, useSource } from "@/shared/source/queries"
import { Panel } from "@/shared/ui/panel"
import { Segmented } from "@/shared/ui/segmented"
import { ErrorState, LoadingState } from "@/shared/ui/states"
import { ActionBars } from "./action-bars"
import { ActivityCore } from "./activity-core"
import { EventFeed } from "./event-feed"
import { useFeedSync } from "./feed-sync"
import { KpiStrip } from "./kpi-strip"
import { StatusRing } from "./status-ring"
import { TrendChart } from "./trend-chart"

const TREND_RANGES = [7, 14, 30] as const

/**
 * 指挥台：KPI 条 + 趋势/活动核心/事件流。
 * 数据每 6 秒一轮；事件流可暂停；动效总开关在系统偏好或顶栏。
 */
export function DashboardPage() {
  const source = useSource()
  const shouldAnimate = useShouldAnimate()
  const [range, setRange] = useState<(typeof TREND_RANGES)[number]>(7)
  const [feedPaused, setFeedPaused] = useState(false)

  useEffect(() => {
    document.title = "指挥台 · bald-admin"
  }, [])

  useFeedSync(feedPaused)

  const trend = useLoginTrend(range)
  const status = useLoginStatus()
  const actions = useOperationActions()

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">运行指挥台</h1>

      <KpiStrip />

      <div className="dashboard-grid min-h-0">
        <Panel
          className="area-trend"
          title="登录趋势"
          meta={(
            <Segmented
              label="趋势时间范围"
              value={String(range)}
              onChange={value => setRange(TREND_RANGES.find(item => String(item) === value) ?? 7)}
              options={TREND_RANGES.map(item => ({
                value: String(item),
                label: `${item} 天`
              }))}
            />
          )}
        >
          <ChartBody<TrendPoint[]> query={trend} render={data => <TrendChart points={data} />} />
        </Panel>

        <Panel
          className="area-core"
          title="活动核心"
          meta={(
            <span className={`inline-flex items-center gap-1.5 ${shouldAnimate && source === "live"
              ? "is-live"
              : ""}`}
            >
              {shouldAnimate && source === "live" && <span className="pulse size-1.5 bg-amber" aria-hidden="true" />}
              {source === "demo"
                ? "演示世界"
                : "实时轮询"}
            </span>
          )}
        >
          <ActivityCore animate={shouldAnimate} />
        </Panel>

        <Panel
          className="area-status"
          title="登录结果"
          meta={<span>近 30 天</span>}
        >
          <ChartBody<DistributionItem[]> query={status} render={data => <StatusRing items={data} />} />
        </Panel>

        <Panel
          className="area-actions"
          title="操作分布"
          meta={<span>近 30 天</span>}
        >
          <ChartBody<DistributionItem[]> query={actions} render={data => <ActionBars items={data} />} />
        </Panel>

        <Panel
          className="area-feed"
          title="事件流"
          meta={<span>{feedPaused ? "已暂停" : "最新 60 条"}</span>}
        >
          <EventFeed paused={feedPaused} onTogglePause={() => setFeedPaused(current => !current)} />
        </Panel>
      </div>
    </div>
  )
}

interface QueryLike<T> {
  readonly isPending: boolean
  readonly isError: boolean
  readonly error: Error | null
  readonly data: T | undefined
}

function ChartBody<T>({ query, render }: {
  readonly query: QueryLike<T>
  readonly render: (data: T) => React.ReactNode
}) {
  if (query.isPending) {
    return <LoadingState />
  }
  if (query.isError) {
    return <ErrorState message={query.error?.message ?? "加载失败"} />
  }
  if (query.data === undefined) {
    return null
  }
  return <>{render(query.data)}</>
}
