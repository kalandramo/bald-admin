import type { DistributionItem } from "@/shared/api/domain"
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts"
import { formatInt, formatPercent } from "@/shared/lib/format"

const TONE: Record<string, string> = {
  allow: "var(--color-amber)",
  deny: "var(--color-steel)",
  error: "var(--color-alert)"
}

export interface StatusRingProps {
  readonly items: readonly DistributionItem[]
}

/**
 * 登录结果分布环（Recharts）：三段弧 + 中心成功率（HTML 文本叠加，
 * 保证可读性与对比度），数值在环下方列出，不单靠颜色表意。
 */
export function StatusRing({ items }: StatusRingProps) {
  const total = items.reduce((acc, item) => acc + item.count, 0)

  if (total === 0) {
    return (
      <div className="flex h-full items-center px-5 py-6">
        <p className="text-sm text-ink-3">近 30 天还没有登录记录</p>
      </div>
    )
  }

  const success = items.find(item => item.label === "allow")?.count ?? 0
  const sorted = [...items].sort((a, b) => b.count - a.count)

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto px-5 py-2">
      <div className="relative size-28 flex-none">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart aria-label={`登录成功 ${formatPercent(success / total, 1)}，共 ${formatInt(total)} 次`}>
            <Pie
              data={sorted}
              dataKey="count"
              nameKey="label"
              innerRadius={38}
              outerRadius={50}
              startAngle={90}
              endAngle={-270}
              paddingAngle={2}
              stroke="none"
              isAnimationActive={false}
            >
              {sorted.map(item => (
                <Cell key={item.label} fill={TONE[item.label] ?? "var(--color-ink-3)"} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="num text-base leading-none text-ink">{formatPercent(success / total, 1)}</span>
          <span className="mt-0.5 text-xs text-ink-3">成功率</span>
        </div>
      </div>

      <ul className="flex flex-none flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs">
        {sorted.map(item => (
          <li key={item.label} className="flex items-center gap-1.5 text-ink-2">
            <span className="size-2 flex-none" style={{ background: TONE[item.label] ?? "var(--color-ink-3)" }} aria-hidden="true" />
            {item.label}
            <span className="num text-ink">{formatInt(item.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
