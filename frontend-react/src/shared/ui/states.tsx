import type { ReactNode } from "react"
import { Button } from "./button"

export function LoadingState({ label = "正在读取" }: { readonly label?: string }) {
  return (
    <div role="status" className="flex h-full min-h-24 flex-col justify-center gap-3 px-5 py-6">
      <span className="text-sm text-ink-3">{label}</span>
      <progress aria-label={label} className="h-0.5 w-full accent-amber" />
    </div>
  )
}

export interface ErrorStateProps {
  readonly message: string
  readonly onRetry?: () => void
}

export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div role="alert" className="flex h-full min-h-24 flex-col items-start justify-center gap-3 px-5 py-6">
      <p className="text-sm text-alert">{message}</p>
      {onRetry !== undefined && (
        <Button variant="ghost" className="h-8 px-3 text-xs" onClick={onRetry}>重试</Button>
      )}
    </div>
  )
}

export function EmptyState({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex h-full min-h-24 items-center px-5 py-6">
      <p className="text-sm text-ink-3">{children}</p>
    </div>
  )
}
