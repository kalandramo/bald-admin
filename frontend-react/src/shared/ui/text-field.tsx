import type { ReactNode } from "react"
import { Eye, EyeOff } from "lucide-react"
import { useId, useState } from "react"

export interface TextFieldProps {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly type?: "text" | "password"
  readonly autoComplete?: string
  readonly error?: string | null
  readonly autoFocus?: boolean
  readonly trailing?: ReactNode
}

/**
 * 输入框：可见 label、密码可见性切换、校验反馈挂在 aria-describedby 上。
 * 不拿 placeholder 当标签——输入一开始提示就没了。
 */
export function TextField({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  error,
  autoFocus,
  trailing
}: TextFieldProps) {
  const id = useId()
  const errorId = `${id}-error`
  const [revealed, setRevealed] = useState(false)
  const isPassword = type === "password"
  const inputType = isPassword && revealed
    ? "text"
    : type

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm text-ink-2">{label}</label>
        {trailing}
      </div>
      <div
        className={`flex h-11 items-center border bg-ground transition-colors duration-200 ease-out-quart focus-within:border-amber ${error ? "border-alert" : "border-line-strong"}`}
      >
        <input
          id={id}
          type={inputType}
          value={value}
          onChange={event => onChange(event.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-base text-ink outline-none"
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed(current => !current)}
            aria-pressed={revealed}
            aria-label={revealed ? "隐藏密码" : "显示密码"}
            className="flex size-11 flex-none items-center justify-center text-ink-3 transition-colors duration-200 ease-out-quart hover:text-ink"
          >
            {revealed
              ? <EyeOff className="size-4" aria-hidden="true" />
              : <Eye className="size-4" aria-hidden="true" />}
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} className="text-sm text-alert">{error}</p>
      )}
    </div>
  )
}
