import type { SecretRecord } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { secretServiceDeleteSecret, secretServiceGetSecret } from "@/api/generated/hooks/secret-service"
import { SecretServiceDeleteSecretResponse } from "@/api/generated/zod/secret-service.zod"
import { ApiFailure } from "@/shared/api/http"
import { toSecretRecord } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 机密的数据层。
 *
 * 与其它页最大的不同：**没有列表查询**。机密是受限资源（契约只有 Get / Delete，
 * `GET /v1/secret` 实测 404），所以这里只有「按 ID 取一条」——查询键带 id，
 * `enabled` 由调用方决定（未输入 ID 时不发请求）。
 *
 * 跨租户的语义照抄后端：**返回 404 而不是 403**（不暴露「别租户里有这条」）。
 * 文案因此不能说「无权限」，只能说「不存在或不属于当前租户」。
 */
export const SECRET_KEY = (id: string) => ["secret", id] as const

export function useSecret(id: string) {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: SECRET_KEY(id),
    enabled: id.trim() !== "",
    retry: false,
    queryFn: async (): Promise<SecretRecord> => {
      if (source === "demo") {
        const hit = getDemoWorld().secret(id)
        if (hit === null) {
          // 演示世界的「不存在」与真实后端同码同文案，页面无需分支
          throw new ApiFailure({
            kind: "http",
            status: 404,
            message: "secret not found",
            reason: "secret/not_found"
          })
        }
        return toSecretRecord(hit)
      }
      return toSecretRecord(await secretServiceGetSecret({ id }))
    }
  })
}

export interface SecretDeleteOutcome {
  readonly id: string
}

export function useDeleteSecret() {
  const source = useAppStore(state => state.source)
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<SecretDeleteOutcome> => {
      if (source === "demo") {
        throw new ApiFailure({
          kind: "http",
          status: 403,
          message: "演示模式不支持删除",
          reason: "demo/read_only"
        })
      }
      const wire = await secretServiceDeleteSecret({ id })
      const parsed = SecretServiceDeleteSecretResponse.parse(wire)
      return { id: parsed.deleted ?? id }
    },
    onSuccess: (_outcome, id) => {
      // 删掉之后同 ID 再查应为 404，缓存必须一起清
      void queryClient.invalidateQueries({
        queryKey: SECRET_KEY(id)
      })
    }
  })
}
