import type { UpdateTenantRequestStatus } from "@/api/generated/model"
import type { TenantList, TenantRecord, TenantState } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  tenantServiceCreateTenant,
  tenantServiceDeleteTenant,
  tenantServiceListTenants,
  tenantServiceUpdateTenant
} from "@/api/generated/hooks/tenant-service"
import {
  TenantServiceCreateTenantResponse,
  TenantServiceDeleteTenantResponse,
  TenantServiceUpdateTenantResponse
} from "@/api/generated/zod/tenant-service.zod"
import { toTenantList, toTenantRecord, toTenantStatusWire } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 租户的数据层。契约面（实测确认）：
 *
 *   - **平台级**：表里没有 TenantID，列表跨租户全量、不分页；
 *   - `CreateTenantRequest` **没有 status** 字段——新建的租户恒为启用（后端写死 "ON"）；
 *   - 状态四值：ON / OFF / **FREEZE**；
 *   - 删除对 `platform` **受保护**：后端回 400 `tenant/platform_protected`，
 *     页面据 `protected` 标记提前禁用入口。
 *
 * 状态读写曾整条断掉（2026-12-15 修）：读侧裸名 miss 导致字段被省略、写侧 gin 传
 * "STATUS_OFF" 而 biz 只认 "OFF" 导致每次 400。本层按「写发枚举名、读两种都认」
 * 使用映射，闭环已由后端判据钉住。
 */
export const TENANTS_QUERY_KEY = ["tenants"] as const

export interface TenantDraft {
  /** 租户编码（业务主键）：创建必填，编辑不可改 */
  readonly id: string
  readonly name: string
  /** 创建时忽略（契约没有该字段）；编辑时用于改状态 */
  readonly state: Exclude<TenantState, "unknown">
  readonly remark: string
}

export const TENANT_STATE_OPTIONS: readonly { readonly value: Exclude<TenantState, "unknown">, readonly label: string, readonly hint: string }[] = [
  { value: "on", label: "启用", hint: "正常可登录" },
  { value: "off", label: "停用", hint: "暂停使用，数据保留" },
  { value: "freeze", label: "冻结", hint: "仅保留数据，业务侧应只读（本域独有状态）" }
]

export function tenantStateLabel(state: TenantState): string {
  return TENANT_STATE_OPTIONS.find(option => option.value === state)?.label ?? "未知"
}

function isDemo(): boolean {
  return useAppStore.getState().source === "demo"
}

export function useTenants() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...TENANTS_QUERY_KEY, source],
    queryFn: async (): Promise<TenantList> => {
      if (source === "demo") {
        return toTenantList(getDemoWorld().tenants())
      }
      const wire = await tenantServiceListTenants()
      return toTenantList(wire)
    }
  })
}

function invalidate(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: TENANTS_QUERY_KEY })
}

export function useCreateTenant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: TenantDraft): Promise<TenantRecord> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      // 刻意不发 status：契约里 CreateTenantRequest 没有这个字段，新建恒为启用。
      // 发了也不会生效（protojson 会当未知字段丢弃或报错），所以不写。
      const wire = await tenantServiceCreateTenant({
        id: draft.id,
        name: draft.name,
        remark: draft.remark
      })
      const parsed = TenantServiceCreateTenantResponse.parse(wire)
      return toTenantRecord(parsed.tenant ?? {})
    },
    onSuccess: () => invalidate(queryClient)
  })
}

export function useUpdateTenant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { readonly id: string, readonly draft: TenantDraft }): Promise<TenantRecord> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const { id, draft } = input
      const wire = await tenantServiceUpdateTenant({ id }, {
        name: draft.name,
        // 生成物按请求各生成一份枚举名义（值相同），值本身来自生成常量。
        status: toTenantStatusWire(draft.state) as UpdateTenantRequestStatus,
        remark: draft.remark
      })
      const parsed = TenantServiceUpdateTenantResponse.parse(wire)
      return toTenantRecord(parsed.tenant ?? {})
    },
    onSuccess: () => invalidate(queryClient)
  })
}

/**
 * 删除。`platform` 受保护（后端 400），页面用 `protected` 提前禁用；
 * 这里仍把后端错误原样上抛，避免「前端禁用了但别处仍调到」时被吞掉。
 */
export function useDeleteTenant() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<string> => {
      if (isDemo()) {
        throw new Error("演示模式不支持写入")
      }
      const wire = await tenantServiceDeleteTenant({ id })
      const parsed = TenantServiceDeleteTenantResponse.parse(wire)
      return parsed.deleted ?? id
    },
    onSuccess: () => invalidate(queryClient)
  })
}
