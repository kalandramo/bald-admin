import type { DistributionItem } from "@/shared/api/domain"
import { formatInt } from "@/shared/lib/format"
import { actionLabel } from "@/shared/lib/labels"

export interface ActionBarsProps {
  readonly items: readonly DistributionItem[]
  readonly limit?: number
}

/** 操作分布条：label 译名 + 条形 + 计数，条形长度按最大值归一 */
export function ActionBars({ items, limit = 5 }: ActionBarsProps) {
  const sorted = [...items].sort((a, b) => b.count - a.count).slice(0, limit)
  const max = Math.max(1, ...sorted.map(item => item.count))
  const overflow = items.length - sorted.length

  if (sorted.length === 0) {
    return (
      <div className="flex h-full items-center px-5 py-6">
        <p className="text-sm text-ink-3">暂无操作审计数据</p>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col justify-start gap-2.5 overflow-y-auto px-5 py-3">
      {sorted.map((item) => {
        const ratio = item.count / max
        return (
          <div key={item.label} className="grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-3">
            <span className="truncate text-sm text-ink-2" title={item.label}>
              {actionLabel(item.label)}
              <span className="ml-1.5 text-ink-3">{item.label}</span>
            </span>
            <span className="relative block h-3.5 border border-line bg-ground" aria-hidden="true">
              <span
                className="absolute inset-y-0 left-0 bg-amber-dim transition-[width] duration-500 ease-out-quart"
                style={{ width: `${(ratio * 100).toFixed(1)}%` }}
              />
            </span>
            <span className="num text-right text-sm text-ink">{formatInt(item.count)}</span>
          </div>
        )
      })}
      {overflow > 0 && (
        <p className="num text-xs text-ink-3">
          还有
          {overflow}
          {" "}
          类未列出
        </p>
      )}
    </div>
  )
}
