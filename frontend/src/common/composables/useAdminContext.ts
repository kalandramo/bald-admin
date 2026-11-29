import { adminPortalServiceGetMyPermissionCode, adminPortalServiceGetNavigation } from "@/api/generated/admin-portal-service"
import { usePermissionStore } from "@/pinia/stores/permission"
import { useUserStore } from "@/pinia/stores/user"
import { resetRouter, router } from "@/router"
import { routerConfig } from "@/router/config"

// 管理门户上下文的按需刷新：权限变更 / 菜单变更后无需重登即可生效。
// 与 guard 的首登装配（GetInitialContext）互补——按需粒度更细，也分别
// 消化了 adminPortal 的另外两个端点。

/** 刷新权限码（GetMyPermissionCode），供 v-permission / checkPermission 消费 */
async function refreshPermissions() {
  const userStore = useUserStore()
  const res = await adminPortalServiceGetMyPermissionCode()
  const codes = res.codes ?? []
  userStore.setPermissions(codes)
  return codes
}

/** 刷新导航（GetNavigation）：重建动态路由并重注册 */
async function refreshNavigation() {
  const permissionStore = usePermissionStore()
  const userStore = useUserStore()
  const res = await adminPortalServiceGetNavigation()
  const items = res.items ?? []
  // 菜单树可解析则整体替换；不可解析（component 缺失等）回退静态路由，
  // 与 guard 的首登装配策略一致。
  const applied = items.length > 0 ? permissionStore.setRoutesFromMenus(items) : false
  if (!applied) {
    routerConfig.dynamic ? permissionStore.setRoutes({ roles: userStore.roles, permissions: userStore.permissions }) : permissionStore.setAllRoutes()
  }
  // 先清旧动态路由（含 meta.backend 标记的后端装配路由），再注册新的
  resetRouter()
  permissionStore.addRoutes.forEach(route => router.addRoute(route))
  return applied
}

export function useAdminContext() {
  return { refreshPermissions, refreshNavigation }
}
