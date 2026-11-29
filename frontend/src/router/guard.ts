import type { Router } from "vue-router"
import { setRouteChange } from "@@/composables/useRouteListener"
import { useTitle } from "@@/composables/useTitle"
import { getToken } from "@@/utils/local-storage"
import NProgress from "nprogress"
import { adminPortalServiceGetInitialContext } from "@/api/generated/admin-portal-service"
import { usePermissionStore } from "@/pinia/stores/permission"
import { useUserStore } from "@/pinia/stores/user"
import { routerConfig } from "@/router/config"
import { isWhiteList } from "@/router/whitelist"

NProgress.configure({ showSpinner: false })

const { setTitle } = useTitle()

const LOGIN_PATH = "/login"

export function registerNavigationGuard(router: Router) {
  // 全局前置守卫
  router.beforeEach(async (to, _from) => {
    NProgress.start()
    const userStore = useUserStore()
    const permissionStore = usePermissionStore()
    // 如果没有登录
    if (!getToken()) {
      // 如果在免登录的白名单中，则直接进入
      if (isWhiteList(to)) return true
      // 其他没有访问权限的页面将被重定向到登录页面
      return `${LOGIN_PATH}?redirect=${encodeURIComponent(to.fullPath)}`
    }
    // 如果已经登录，并准备进入 Login 页面，则重定向到主页
    if (to.path === LOGIN_PATH) return "/"
    // 如果用户已经获得其权限信息
    if (userStore.isGotUserInfo) return true
    // 否则要重新获取权限信息
    try {
      await userStore.getInfo()
      // 注意：角色和权限必须是数组！ 例如: ["admin"] 或 ["permission:page-level"]
      const { roles, permissions } = userStore
      // 动态上下文：adminPortal 初始上下文（菜单树 + 权限码）。任何失败
      // （接口不存在、权限不足、菜单数据不可解析）都回退静态路由，不阻断登录。
      let dynamicApplied = false
      if (routerConfig.dynamic) {
        try {
          const ctx = await adminPortalServiceGetInitialContext()
          if (ctx.permissions?.length) userStore.setPermissions(ctx.permissions)
          if (ctx.menus?.length) {
            dynamicApplied = permissionStore.setRoutesFromMenus(ctx.menus)
            if (!dynamicApplied) console.warn("[router] 后端菜单不可解析（component 缺失或不匹配），已回退静态路由")
          }
        } catch {
          console.warn("[router] 初始上下文获取失败，已回退静态路由")
        }
      }
      // 生成可访问的 Routes（动态菜单未生效时按角色/权限过滤静态路由）
      if (!dynamicApplied) {
        routerConfig.dynamic ? permissionStore.setRoutes({ roles, permissions }) : permissionStore.setAllRoutes()
      }
      // 将 "有访问权限的动态路由" 添加到 Router 中
      permissionStore.addRoutes.forEach(route => router.addRoute(route))
      // 设置 replace: true, 因此导航将不会留下历史记录
      return { ...to, replace: true }
    } catch (error) {
      // 过程中发生任何错误，都直接重置 Token，并重定向到登录页面
      userStore.resetToken()
      ElMessage.error((error as Error).message || "路由守卫发生错误")
      return LOGIN_PATH
    }
  })

  // 全局后置钩子
  router.afterEach((to) => {
    setRouteChange(to)
    setTitle(to.meta.title)
    NProgress.done()
  })
}
