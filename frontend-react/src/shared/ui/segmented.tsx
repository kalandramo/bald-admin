import type { KeyboardEvent } from "react"
import { useRef } from "react"

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
}

export interface SegmentedProps<T extends string> {
  /** 无障碍名称：这组选项在选什么 */
  readonly label: string
  readonly options: readonly SegmentedOption<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
}

/**
 * 分段选择：radio 语义 + 方向键左右切换，焦点跟着选中项走。
 */
export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null)

  function move(offset: number): void {
    const index = options.findIndex(option => option.value === value)
    const next = options[(index + offset + options.length) % options.length]
    if (next === undefined) {
      return
    }
    onChange(next.value)
    const radios = groupRef.current?.querySelectorAll<HTMLButtonElement>("[role='radio']")
    radios?.[(index + offset + options.length) % options.length]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault()
      move(1)
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault()
      move(-1)
    }
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex border border-line-strong bg-ground p-0.5"
    >
      {options.map((option) => {
        const checked = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked
              ? 0
              : -1}
            onClick={() => onChange(option.value)}
            className={`h-7 px-3 text-xs transition-colors duration-200 ease-out-quart ${checked ? "bg-amber font-semibold text-ground" : "text-ink-2 hover:bg-raised hover:text-ink"}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
