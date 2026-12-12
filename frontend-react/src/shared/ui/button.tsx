import type { ButtonHTMLAttributes } from "react"

type Variant = "primary" | "ghost"

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: Variant
}

const BASE = "inline-flex h-10 items-center justify-center gap-2 px-5 font-display text-sm font-semibold tracking-wide transition-[background-color,border-color,color,translate] duration-200 ease-out-quart active:translate-y-px disabled:translate-y-0 disabled:opacity-45"
const VARIANTS: Record<Variant, string> = {
  primary: "bg-amber text-ground hover:bg-ink",
  ghost: "border border-line-strong text-ink-2 hover:bg-raised hover:text-ink"
}

export function Button({ variant = "primary", className, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`${BASE} ${VARIANTS[variant]} ${className ?? ""}`}
      {...rest}
    />
  )
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 图标按钮没有可见文字，必须给无障碍名称 */
  readonly "aria-label": string
}

const ICON_BASE = "inline-flex size-8 items-center justify-center border border-line text-ink-2 transition-colors duration-200 ease-out-quart hover:border-line-strong hover:bg-raised hover:text-ink disabled:opacity-45"

export function IconButton({ className, type = "button", ...rest }: IconButtonProps) {
  return <button type={type} className={`${ICON_BASE} ${className ?? ""}`} {...rest} />
}
