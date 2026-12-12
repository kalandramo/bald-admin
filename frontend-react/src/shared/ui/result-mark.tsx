import type { AuditResult } from "@/shared/api/domain"
import { resultLabel } from "@/shared/lib/labels"

const MARK: Record<AuditResult, string> = {
  allow: "bg-amber",
  deny: "bg-steel",
  error: "bg-alert",
  unknown: "bg-ink-3"
}

const TEXT: Record<AuditResult, string> = {
  allow: "text-amber",
  deny: "text-steel",
  error: "text-alert",
  unknown: "text-ink-2"
}

/** 结果标记：色块 + 文字，不单靠颜色区分 */
export function ResultMark({ result }: { readonly result: AuditResult }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${TEXT[result]}`}>
      <span className={`size-1.5 flex-none ${MARK[result]}`} aria-hidden="true" />
      {resultLabel(result)}
    </span>
  )
}
