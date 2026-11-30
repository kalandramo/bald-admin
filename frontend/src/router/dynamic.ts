import type { RouteMeta, RouteRecordRaw } from "vue-router"
import type { MenuRouteItem } from "@/api/generated/model"
import { DASHBOARD_PATH } from "@/router/config"

// 后端菜单树 → vue-router 路由表的装配器。
//
// 数据源是 AdminPortalService.GetInitialContext / GetNavigation 返回的
// MenuRouteItem[]（扁平项带 children，component 是 "system/menus/index.vue"
// 形式的页面路径）。顶层统一包 Layouts 壳，与静态 dynamicRoutes 同构；
// 静态路由的角色过滤（meta.roles）对后端菜单树不需要——后端下发前已按
// 「当前用户可见」过滤。meta.backend 标记用于 resetRouter 识别清理。

const Layouts = () => import("@/layouts/index.vue")

// 页面组件解析表：import.meta.glob 静态展开所有页面，key 形如
// "/src/pages/system/menus/index.vue"，与后端 component 字段拼接后匹配。
const pageModules = import.meta.glob("@/pages/**/*.vue")

function resolvePage(component?: string) {
  if (!component) return undefined
  const key = `/src/pages/${component.replace(/^\/+/, "")}`
  return pageModules[key]
}

function routeMeta(item: MenuRouteItem): RouteMeta {
  // 图标仅接受 Element Plus 图标名（PascalCase）；lucide:* 等外部协议先不接，
  // 避免未解析图标在侧边栏渲染报错。
  const icon = item.icon && /^[A-Z]/.test(item.icon)
    ? { elIcon: item.icon as RouteMeta["elIcon"] }
    : {}
  return {
    title: item.title || item.name || item.path || "",
    ...icon,
    backend: true
  }
}

function buildChildren(items: MenuRouteItem[]): { children: RouteRecordRaw[], unresolved: number } {
  const children: RouteRecordRaw[] = []
  let unresolved = 0
  for (const item of items) {
    const component = resolvePage(item.component)
    if (!item.path || !item.name || !component) {
      unresolved++
      continue
    }
    children.push({
      path: item.path,
      name: item.name,
      component,
      meta: routeMeta(item)
    })
  }
  return { children, unresolved }
}

/**
 * 把后端菜单树装配成可注册的路由表。
 *
 * 返回 unresolved（因 path/name/component 缺失或无法解析被丢弃的节点数）：
 * 大于 0 说明后端菜单数据不完整（如种子数据未配 component），调用方应
 * 回退静态路由，避免导航出现不可达项。
 */
export function buildRoutesFromMenus(menus: MenuRouteItem[]): { routes: RouteRecordRaw[], unresolved: number } {
  // 顶层按 order 升序（与后端菜单管理页的 Order 字段语义一致）
  const sorted = [...menus].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const routes: RouteRecordRaw[] = []
  let unresolved = 0

  for (const item of sorted) {
    if (!item.path) {
      unresolved++
      continue
    }
    if (item.children?.length) {
      const built = buildChildren(item.children)
      unresolved += built.unresolved
      if (built.children.length === 0) {
        unresolved++
        continue
      }
      routes.push({
        path: item.path,
        name: item.name,
        component: Layouts,
        redirect: item.redirect || built.children[0]?.path || DASHBOARD_PATH,
        // alwaysShow 仅多子级需要；单子级缺省时侧边栏把唯一子项折叠为一项，
        // 与静态路由（/tenants 等）的观感一致
        meta: { ...routeMeta(item), alwaysShow: built.children.length > 1 },
        children: built.children
      })
    } else {
      const component = resolvePage(item.component)
      if (!item.name || !component) {
        unresolved++
        continue
      }
      // 单页面项：包一层 Layouts，子路由 path 置空承载页面
      routes.push({
        path: item.path,
        name: item.name,
        component: Layouts,
        meta: routeMeta(item),
        children: [
          {
            path: "",
            name: `${item.name}Index`,
            component,
            meta: routeMeta(item)
          }
        ]
      })
    }
  }

  return { routes, unresolved }
}
