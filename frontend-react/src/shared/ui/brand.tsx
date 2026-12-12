export const BRAND_PATH = "M11 7v18M11 17c0-3.3 2.7-6 6-6s6 2.7 6 6-2.7 6-6 6-6-2.7-6-6Z"

/** 与 favicon 同形的标记：琥珀色描边的 b */
export function BrandMark({ className = "size-6" }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" fill="var(--color-raised)" />
      <path
        d={BRAND_PATH}
        fill="none"
        stroke="var(--color-amber)"
        strokeWidth="3"
      />
    </svg>
  )
}
