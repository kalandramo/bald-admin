import { useTweenedNumber } from "@/shared/hooks/use-tween"
import { formatDelta, formatInt, toDelta } from "@/shared/lib/format"
import { useLoginTrend, useOverview } from "@/shared/source/queries"

interface Cell {
  readonly label: string
  readonly value: number
  readonly delta?: string
  readonly deltaUp?: boolean
}

/** 概览四卡：数字做主角，日环比只作角标（趋势数据来自登录趋势接口） */
export function KpiStrip() {
  const overview = useOverview()
  const trend = useLoginTrend(7)

  if (overview.isPending) {
    return (
      <div className="panel flex h-24 items-center px-5">
        <span role="status" className="text-sm text-ink-3">正在读取概览</span>
      </div>
    )
  }
  if (overview.isError) {
    return (
      <div className="panel flex h-24 items-center px-5">
        <p role="alert" className="text-sm text-alert">{overview.error.message}</p>
      </div>
    )
  }
  const data = overview.data
  if (data === undefined) {
    return null
  }
  const yesterday = trend.data?.at(-2)?.count
  const todayLogins = data.todayLogins
  const cells: readonly Cell[] = [
    { label: "用户", value: data.userCount },
    { label: "角色", value: data.roleCount },
    {
      label: "今日登录",
      value: todayLogins,
      ...deltaCell(todayLogins, yesterday)
    },
    { label: "今日操作", value: data.todayOperations }
  ]

  return (
    <div className="panel grid min-h-24 grid-cols-2 md:h-24 md:grid-cols-4">
      {cells.map((cell, index) => (
        <div
          key={cell.label}
          className={`flex flex-col justify-center gap-1 px-5 ${index > 0
            ? "border-l border-line"
            : ""} ${index === 2
            ? "max-md:border-l-0"
            : ""} ${index >= 2
            ? "max-md:border-t max-md:border-line"
            : ""}`}
        >
          <span className="text-xs text-ink-3">{cell.label}</span>
          <span className="num text-2xl leading-none text-ink xl:text-3xl">
            <Tweened value={cell.value} />
          </span>
          {cell.delta !== undefined && (
            <span className="num text-xs text-ink-3">
              较昨日
              {" "}
              {cell.delta}
              {cell.deltaUp === true && " ↑"}
              {cell.deltaUp === false && " ↓"}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function deltaCell(current: number, previous: number | undefined): { delta?: string, deltaUp?: boolean } {
  if (previous === undefined || previous === 0) {
    return {}
  }
  const delta = toDelta(current, previous)
  return {
    delta: formatDelta(delta),
    deltaUp: delta.ratio !== null && delta.ratio >= 0
  }
}

function Tweened({ value }: { readonly value: number }) {
  const shown = useTweenedNumber(value)
  return formatInt(Math.round(shown))
}
