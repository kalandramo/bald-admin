import { Outlet } from "@tanstack/react-router"

export function RootLayout() {
  return <Outlet />
}

export function Notice({ title }: { readonly title: string }) {
  return (
    <div className="flex h-full items-center justify-center">
      <p className="font-display text-lg text-ink-2">{title}</p>
    </div>
  )
}
