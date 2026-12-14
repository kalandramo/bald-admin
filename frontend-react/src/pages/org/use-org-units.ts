import type { UpdateOrgUnitRequestType } from "@/api/generated/model"
import type { OrgUnitKind, OrgUnitNode, OrgUnitPage } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  orgUnitServiceCreateOrgUnit,
  orgUnitServiceDeleteOrgUnit,
  orgUnitServiceListOrgUnitChildren,
  orgUnitServiceListOrgUnits,
  orgUnitServiceUpdateOrgUnit
} from "@/api/generated/hooks/org-unit-service"
import {
  OrgUnitServiceCreateOrgUnitResponse,
  OrgUnitServiceDeleteOrgUnitResponse,
  OrgUnitServiceUpdateOrgUnitResponse
} from "@/api/generated/zod/org-unit-service.zod"
import { toOrgUnitNode, toOrgUnitPage, toOrgUnitTypeWire } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 组织单元的数据层。**本域与前几页的形状不同**（契约事实）：
 *
 *   - `GET /v1/org-units` 只返回**根节点**（分页，children 不预填）；
 *   - 子节点要 `GET /v1/org-units/{code}/children` 单独取，分页、**不递归**。
 *
 * 所以页面是懒加载树：展开某个节点才发那一次请求。别把它写成「一次拉全树」——
 * 那会需要 N 次串行请求，且与契约的分页语义冲突（后端明确为此改过实现）。
 *
 * 写路径的两个坑（都实测过）：
 *   - `type` 必须发 `TYPE_*`（带前缀）；裸名会被 protojson 解析成 UNSPECIFIED 并省略；
 *   - `parent_id` 传空串表示**不改**（不能靠它把节点移为根）——这是后端刻意的语义，
 *     因为此前用「与父比较」的写法会把父节点清空。
 */
export const ORG_UNITS_QUERY_KEY = ["org-units"] as const
export const ORG_ROOTS_PAGE_SIZE = 20
export const ORG_CHILDREN_PAGE_SIZE = 50

export interface OrgUnitDraft {
  readonly code: string
  readonly name: string
  readonly kind: OrgUnitKind
  /** 父节点 code；空串 = 根节点（创建时），或「不改父」（编辑时） */
  readonly parentCode: string
  readonly enabled: boolean
  readonly sortOrder: number
  /** 负责人**用户 ID**（契约请求体只有 leader_id；leader_name 由响应回填） */
  readonly leaderId: string
  readonly remark: string
  readonly description: string
}

function isDemo(): boolean {
  return useAppStore.getState().source === "demo"
}

/** 根节点的一页。演示模式读本地树。 */
export function useOrgUnitRoots(page: number) {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [
      ...ORG_UNITS_QUERY_KEY,
      "roots",
      source,
      page
    ],
    queryFn: async (): Promise<OrgUnitPage> => {
      if (source === "demo") {
        return toOrgUnitPage(getDemoWorld().orgUnitRoots(page))
      }
      const wire = await orgUnitServiceListOrgUnits({
        "paging.page": page,
        "paging.page_size": ORG_ROOTS_PAGE_SIZE
      })
      return toOrgUnitPage(wire)
    }
  })
}

/**
 * 某节点的直接子节点。`enabled` 为 false 时不发请求（节点没展开）——
 * 这正是懒加载树的省流量之处，也让「未展开」与「展开后确实没有子节点」可区分。
 */
export function useOrgUnitChildren(code: string, enabled: boolean) {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [
      ...ORG_UNITS_QUERY_KEY,
      "children",
      source,
      code
    ],
    enabled: enabled && code !== "",
    queryFn: async (): Promise<OrgUnitPage> => {
      if (source === "demo") {
        return toOrgUnitPage(getDemoWorld().orgUnitChildren(code))
      }
      const wire = await orgUnitServiceListOrgUnitChildren({ code }, {
        "paging.page": 1,
        "paging.page_size": ORG_CHILDREN_PAGE_SIZE
      })
      return toOrgUnitPage(wire)
    }
  })
}

/** 创建后刷新根列表——新节点可能是根，也可能挂在某个已展开的父下，一并失效。 */
function invalidateAll(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: ORG_UNITS_QUERY_KEY })
}

export function useCreateOrgUnit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: OrgUnitDraft): Promise<OrgUnitNode> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const wire = await orgUnitServiceCreateOrgUnit({
        code: draft.code,
        name: draft.name,
        type: toOrgUnitTypeWire(draft.kind),
        parent_id: draft.parentCode,
        status: draft.enabled
          ? "STATUS_ON"
          : "STATUS_OFF",
        sort_order: draft.sortOrder,
        leader_id: draft.leaderId,
        remark: draft.remark,
        description: draft.description
      })
      const parsed = OrgUnitServiceCreateOrgUnitResponse.parse(wire)
      return toOrgUnitNode(parsed.org_unit ?? {})
    },
    onSuccess: () => invalidateAll(queryClient)
  })
}

export function useUpdateOrgUnit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { readonly code: string, readonly draft: OrgUnitDraft }): Promise<OrgUnitNode> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const { code, draft } = input
      const wire = await orgUnitServiceUpdateOrgUnit({ code }, {
        name: draft.name,
        // 生成物按「每个请求」各生成一份枚举类型（CreateOrgUnitRequestType /
        // UpdateOrgUnitRequestType），值相同但名义不同；值本身仍来自生成常量。
        type: toOrgUnitTypeWire(draft.kind) as UpdateOrgUnitRequestType,
        // 空串 = 不改父（后端语义）；传了别的值会做防环校验，冲突回 400 org/cycle
        parent_id: draft.parentCode,
        status: draft.enabled
          ? "STATUS_ON"
          : "STATUS_OFF",
        sort_order: draft.sortOrder,
        leader_id: draft.leaderId,
        remark: draft.remark,
        description: draft.description
      })
      const parsed = OrgUnitServiceUpdateOrgUnitResponse.parse(wire)
      return toOrgUnitNode(parsed.org_unit ?? {})
    },
    onSuccess: () => invalidateAll(queryClient)
  })
}

/**
 * 删除。后端**有子节点时拒绝**（400 `org/has_children`，与菜单的级联删除相反），
 * 这里把那个错误原样上抛，由页面解释成「先删子节点」而不是一句「删除失败」。
 */
export function useDeleteOrgUnit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (code: string): Promise<string> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const wire = await orgUnitServiceDeleteOrgUnit({ code })
      const parsed = OrgUnitServiceDeleteOrgUnitResponse.parse(wire)
      return parsed.deleted ?? code
    },
    onSuccess: () => invalidateAll(queryClient)
  })
}
