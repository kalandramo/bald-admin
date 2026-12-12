import type { ReactNode } from "react"
import { useId } from "react"

export interface PanelProps {
  readonly title: ReactNode
  /** 标题右侧的说明：时间范围、单位、控件 */
  readonly meta?: ReactNode
  readonly children: ReactNode
  readonly className?: string
  readonly bodyClassName?: string
}

/** 面板：标题栏 + 内容区。内容区默认撑满剩余高度并可收缩，便于内部滚动 */
export function Panel({ title, meta, children, className, bodyClassName }: PanelProps) {
  const titleId = useId()
  return (
    <section className={`panel ${className ?? ""}`} aria-labelledby={titleId}>
      <div className="panel-head">
        <h2 id={titleId} className="panel-title">{title}</h2>
        {meta !== undefined && <span className="panel-meta">{meta}</span>}
      </div>
      <div className={`min-h-0 flex-1 ${bodyClassName ?? ""}`}>{children}</div>
    </section>
  )
}
