import type { RouteRecordRaw } from "vue-router"
import type { MenuRouteItem } from "@/api/generated/model"
import { pinia } from "@/pinia"
import { constantRoutes, dynamicRoutes } from "@/router"
import { routerConfig } from "@/router/config"
import { buildRoutesFromMenus } from "@/router/dynamic"
import { flatMultiLevelRoutes } from "@/router/helper"

interface UserPermissionInfo {
  roles: string[]
  permissions: string[]
}

function hasPermission(userPermissionInfo: UserPermissionInfo, route: RouteRecordRaw) {
  const routeRoles = route.meta?.roles
  const routePermissions = route.meta?.permissions
  const hasRoles = routeRoles !== undefined
  const hasPermissions = routePermissions !== undefined
  if (!hasRoles && !hasPermissions) return true
  const matchedRole = routeRoles?.some(role => userPermissionInfo.roles.includes(role)) ?? false
  const matchedPermission = routePermissions?.some(permission => userPermissionInfo.permissions.includes(permission)) ?? false
  return matchedRole || matchedPermission
}

function filterDynamicRoutes(routes: RouteRecordRaw[], userPermissionInfo: UserPermissionInfo) {
  const res: RouteRecordRaw[] = []
  routes.forEach((route) => {
    const tempRoute = { ...route }
    if (hasPermission(userPermissionInfo, tempRoute)) {
      if (tempRoute.children) {
        tempRoute.children = filterDynamicRoutes(tempRoute.children, userPermissionInfo)
      }
      res.push(tempRoute)
    }
  })
  return res
}

export const usePermissionStore = defineStore("permission", () => {
  // 可访问的路由
  const routes = ref<RouteRecordRaw[]>([])

  // 有访问权限的动态路由
  const addRoutes = ref<RouteRecordRaw[]>([])

  // 根据角色和权限生成可访问的 Routes（可访问的路由 = 常驻路由 + 有访问权限的动态路由）
  const setRoutes = (userPermissionInfo: UserPermissionInfo) => {
    const accessedRoutes = filterDynamicRoutes(dynamicRoutes, userPermissionInfo)
    set(accessedRoutes)
  }

  // 所有路由 = 所有常驻路由 + 所有动态路由
  const setAllRoutes = () => {
    set(dynamicRoutes)
  }

  // 后端菜单树 → 可访问路由。装配中任何节点不可解析（path/name/component 缺失）
  // 即整体放弃并返回 false，由调用方回退静态路由，避免导航出现不可达项。
  const setRoutesFromMenus = (menus: MenuRouteItem[]) => {
    const built = buildRoutesFromMenus(menus)
    if (built.routes.length === 0 || built.unresolved > 0) return false
    set(built.routes)
    return true
  }

  // 统一设置
  const set = (accessedRoutes: RouteRecordRaw[]) => {
    routes.value = constantRoutes.concat(accessedRoutes)
    addRoutes.value = routerConfig.thirdLevelRouteCache ? flatMultiLevelRoutes(accessedRoutes) : accessedRoutes
  }

  return { routes, addRoutes, setRoutes, setAllRoutes, setRoutesFromMenus }
})

/**
 * @description 在 SPA 应用中可用于在 pinia 实例被激活前使用 store
 * @description 在 SSR 应用中可用于在 setup 外使用 store
 */
export function usePermissionStoreOutside() {
  return usePermissionStore(pinia)
}
