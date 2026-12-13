import type { MenuKind, MenuNode, MenuTree } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  menuServiceCreateMenu,
  menuServiceDeleteMenu,
  menuServiceListMenus,
  menuServiceUpdateMenu
} from "@/api/generated/hooks/menu-service"
import {
  MenuServiceCreateMenuResponse,
  MenuServiceDeleteMenuResponse,
  MenuServiceUpdateMenuResponse
} from "@/api/generated/zod/menu-service.zod"
import { toMenuNode, toMenuTree } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 菜单管理的数据层。
 *
 * URL、方法、类型全部来自 orval 生成的 hooks（契约 = backend openapi.yaml），
 * 响应在进入领域层之前逐层过 zod（含第二层以后的 children，见 mapping 的
 * parseMenuNode 说明）。演示模式读本地树，写操作由页面禁用。
 */
export const MENUS_QUERY_KEY = ["menus"] as const

/** 表单里的菜单类型：unknown 是读侧对 UNSPECIFIED 的归一，写侧不允许 */
export type EditableKind = Exclude<MenuKind, "unknown">

export interface MenuDraft {
  readonly id: string
  readonly parentId: string
  readonly kind: EditableKind
  readonly name: string
  readonly title: string
  readonly path: string
  readonly component: string
  readonly icon: string
  readonly order: number
  /** 更新时映射为 STATUS_ON / STATUS_OFF；创建时后端恒写 ON，此字段被忽略 */
  readonly enabled: boolean
  readonly remark: string
}

const KIND_TO_WIRE: Record<EditableKind, "TYPE_CATALOG" | "TYPE_MENU" | "TYPE_BUTTON"> = {
  catalog: "TYPE_CATALOG",
  menu: "TYPE_MENU",
  button: "TYPE_BUTTON"
}

export function useMenuTree() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...MENUS_QUERY_KEY, source],
    queryFn: async (): Promise<MenuTree> => {
      if (source === "demo") {
        return toMenuTree(getDemoWorld().menus())
      }
      const wire = await menuServiceListMenus()
      return toMenuTree(wire)
    }
  })
}

export function useCreateMenu() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: MenuDraft): Promise<MenuNode> => {
      const wire = await menuServiceCreateMenu({
        id: draft.id,
        parent_id: draft.parentId,
        type: KIND_TO_WIRE[draft.kind],
        name: draft.name,
        path: draft.path,
        component: draft.component,
        title: draft.title,
        icon: draft.icon,
        order: draft.order,
        remark: draft.remark
      })
      const parsed = MenuServiceCreateMenuResponse.parse(wire)
      return toMenuNode(parsed.menu)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MENUS_QUERY_KEY })
  })
}

export function useUpdateMenu() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, draft }: { readonly id: string, readonly draft: MenuDraft }): Promise<MenuNode> => {
      const wire = await menuServiceUpdateMenu({ id }, {
        id,
        parent_id: draft.parentId,
        type: KIND_TO_WIRE[draft.kind],
        name: draft.name,
        title: draft.title,
        path: draft.path,
        component: draft.component,
        icon: draft.icon,
        order: draft.order,
        // 契约用显式标志区分「把 order 改成 0」与「不改 order」：表单总是给出
        // 完整值，所以这里恒为 true，让 0 也是有效值而不是被当成缺省。
        order_set: true,
        status: draft.enabled
          ? "STATUS_ON"
          : "STATUS_OFF",
        remark: draft.remark
      })
      const parsed = MenuServiceUpdateMenuResponse.parse(wire)
      return toMenuNode(parsed.menu)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MENUS_QUERY_KEY })
  })
}

/**
 * 删除是级联的：后端会把该节点的整棵子树一起删掉。
 *
 * 但响应**不返回删除数量**——契约的 `deleted` 字段是回显的 id（实测 2026-12-14：
 * 删一棵子树后返回 `"deleted": "menu-live-test"`，不是数字）。所以这里就按契约
 * 原样返回 id，不编造一个计数；「会删掉几个子孙」由页面按树自己算给用户看。
 */
export function useDeleteMenu() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      const wire = await menuServiceDeleteMenu({ id })
      const parsed = MenuServiceDeleteMenuResponse.parse(wire)
      return parsed.deleted ?? id
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MENUS_QUERY_KEY })
  })
}
