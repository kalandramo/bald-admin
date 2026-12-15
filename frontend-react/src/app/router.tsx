import type { QueryClient } from "@tanstack/react-query"
import { createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, redirect } from "@tanstack/react-router"
import { z } from "zod"
import { safeRedirect } from "@/shared/auth/redirect"
import { useSession } from "@/shared/auth/session"
import { useAppStore } from "@/shared/source/app-store"
import { queryClient } from "./query-client"
import { Notice, RootLayout } from "./root-layout"
import { Shell } from "./shell"

export interface RouterContext {
  readonly queryClient: QueryClient
}

const loginSearchSchema = z.object({
  redirect: z.string().optional().catch(undefined)
})

export const AUDIT_CATEGORY_OPTIONS = [
  "all",
  "login",
  "operation",
  "api",
  "data_access",
  "permission"
] as const
export const AUDIT_RESULT_OPTIONS = ["all", "allow", "deny", "error"] as const

export const auditSearchSchema = z.object({
  category: z.enum(AUDIT_CATEGORY_OPTIONS).optional().catch("all"),
  result: z.enum(AUDIT_RESULT_OPTIONS).optional().catch("all"),
  subject: z.string().max(64).optional().catch("")
})

/** 字典页的选中类型进 URL：刷新/分享/后退都能复现同一视图 */
const dictSearchSchema = z.object({
  type: z.string().max(64).optional().catch(undefined)
})

/** 能进受保护页面的条件：有 token，或者明确选了演示数据 */
function requireAccess(href: string): void {
  const hasToken = useSession.getState().token !== null
  const demo = useAppStore.getState().source === "demo"
  if (!hasToken && !demo) {
    throw redirect({
      to: "/login",
      search: { redirect: href }
    })
  }
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: () => <Notice title="页面不存在" />
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: loginSearchSchema,
  beforeLoad: ({ search }) => {
    if (useSession.getState().token !== null) {
      throw redirect({ href: safeRedirect(search.redirect) ?? "/" })
    }
  },
  component: lazyRouteComponent(() => import("@/pages/login/login-page"), "LoginPage")
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: ({ location }) => {
    requireAccess(location.href)
  },
  component: Shell
})

const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: lazyRouteComponent(() => import("@/pages/dashboard/dashboard-page"), "DashboardPage")
})

const auditRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/audit",
  validateSearch: auditSearchSchema,
  component: lazyRouteComponent(() => import("@/pages/audit/audit-page"), "AuditPage")
})

const usersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/users",
  component: lazyRouteComponent(() => import("@/pages/users/users-page"), "UsersPage")
})

const menusRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/menus",
  component: lazyRouteComponent(() => import("@/pages/menu/menu-page"), "MenuPage")
})

const languagesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/languages",
  component: lazyRouteComponent(() => import("@/pages/languages/languages-page"), "LanguagesPage")
})

const inboxRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/inbox",
  component: lazyRouteComponent(() => import("@/pages/inbox/inbox-page"), "InboxPage")
})

const secretsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/secrets",
  component: lazyRouteComponent(() => import("@/pages/secrets/secrets-page"), "SecretsPage")
})

const tenantsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tenants",
  component: lazyRouteComponent(() => import("@/pages/tenants/tenants-page"), "TenantsPage")
})

const positionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/positions",
  component: lazyRouteComponent(() => import("@/pages/positions/positions-page"), "PositionsPage")
})

const orgUnitsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/org-units",
  component: lazyRouteComponent(() => import("@/pages/org/org-units-page"), "OrgUnitsPage")
})

const tasksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tasks",
  component: lazyRouteComponent(() => import("@/pages/tasks/tasks-page"), "TasksPage")
})

const dictsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/dicts",
  validateSearch: dictSearchSchema,
  component: lazyRouteComponent(() => import("@/pages/dict/dict-page"), "DictPage")
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([
    dashboardRoute,
    auditRoute,
    usersRoute,
    menusRoute,
    languagesRoute,
    dictsRoute,
    tasksRoute,
    orgUnitsRoute,
    positionsRoute,
    tenantsRoute,
    secretsRoute,
    inboxRoute
  ])
])

export const router = createRouter({
  routeTree,
  context: { queryClient },
  // 鼠标悬停就预取页面代码块，点下去不等网络
  defaultPreload: "intent",
  defaultPendingMs: 300,
  defaultPendingComponent: () => <Notice title="正在打开" />,
  scrollRestoration: true
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
