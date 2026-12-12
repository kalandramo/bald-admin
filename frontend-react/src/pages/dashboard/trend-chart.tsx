import type { TrendPoint } from "@/shared/api/domain"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts"
import { formatInt, formatShortDate } from "@/shared/lib/format"

export interface TrendChartProps {
  readonly points: readonly TrendPoint[]
}

/**
 * 登录趋势面积图（Recharts）。读数以固定位置展示，不用跟随光标的浮层，
 * 少一处遮挡也避免窄容器里的翻转错位。
 */
export function TrendChart({ points }: TrendChartProps) {
  const data = points.map(point => ({ date: point.date, count: point.count }))
  const max = Math.max(1, ...data.map(point => point.count))
  const average = data.length === 0
    ? 0
    : Math.round(data.reduce((acc, point) => acc + point.count, 0) / data.length)
  const peak = data.reduce<{ date: string, count: number } | null>(
    (best, point) => best === null || point.count > best.count
      ? point
      : best,
    null
  )

  return (
    <div className="relative h-full min-h-32 w-full">
      <div className="num absolute right-3 top-1 z-10 text-sm text-ink-3">
        峰值
        {" "}
        {formatInt(max)}
        {" · "}
        日均
        {" "}
        {formatInt(average)}
      </div>

      {/* Recharts 自身是画布式图表，键盘不可达；用透明数据表补无障碍路径 */}
      <table className="sr-only">
        <caption>近 7 天每日登录次数</caption>
        <thead>
          <tr>
            <th scope="col">日期</th>
            <th scope="col">登录次数</th>
          </tr>
        </thead>
        <tbody>
          {data.map(point => (
            <tr key={point.date}>
              <th scope="row">{point.date}</th>
              <td>{point.count}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{
            top: 26,
            right: 10,
            bottom: 0,
            left: -8
          }}
          aria-label={`近 ${data.length} 天登录趋势：峰值 ${peak?.date ?? ""} ${peak?.count ?? 0}，日均 ${average}`}
        >
          <CartesianGrid stroke="var(--color-line)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatShortDate}
            tick={{ fill: "var(--color-ink-3)", fontSize: 12 }}
            stroke="var(--color-line-strong)"
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            tick={{ fill: "var(--color-ink-3)", fontSize: 12 }}
            stroke="var(--color-line-strong)"
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            cursor={{ stroke: "var(--color-line-strong)", strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const item = payload?.[0]?.payload as TrendPoint | undefined
              if (!active || item === undefined) {
                return null
              }
              return (
                <div className="num border border-line-strong bg-ground px-3 py-1.5 text-sm text-ink">
                  {item.date}
                  <span className="ml-2 text-amber">{formatInt(item.count)}</span>
                </div>
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="count"
            name="登录次数"
            stroke="var(--color-amber)"
            strokeWidth={2}
            fill="var(--color-amber)"
            fillOpacity={0.12}
            isAnimationActive={false}
            dot={false}
            activeDot={{
              r: 4,
              fill: "var(--color-amber)",
              stroke: "var(--color-ground)",
              strokeWidth: 2
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
