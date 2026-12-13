import type { UserPage } from "@/shared/api/domain"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  userServiceCreateUser,
  userServiceDeleteUser,
  userServiceListUsers,
  userServiceUpdateUser
} from "@/api/generated/hooks/user-service"
import {
  UserServiceCreateUserResponse,
  UserServiceDeleteUserResponse,
  UserServiceListUsersResponse,
  UserServiceUpdateUserResponse
} from "@/api/generated/zod/user-service.zod"
import { toUserPage } from "@/shared/api/mapping"
import { getDemoWorld } from "@/shared/demo/instance"
import { useAppStore } from "@/shared/source/app-store"

/**
 * 用户管理的数据层。
 *
 * URL、方法、请求/响应类型全部来自 orval 生成的 hooks（契约 = 后端 openapi.yaml）；
 * 响应由生成的 zod schema 在进入领域层前 parse——不符即抛「接口返回与契约不符」
 * （设计文档 FR-8）。演示模式读本地假世界，写操作由页面禁用。
 */
export const USERS_QUERY_KEY = ["users"] as const

export interface UserDraft {
  readonly id: string
  readonly username: string
  readonly roles: readonly string[]
  /** 创建时必填；编辑时留空表示不改密码 */
  readonly password: string
}

export function useUserPage() {
  const source = useAppStore(state => state.source)
  return useQuery({
    queryKey: [...USERS_QUERY_KEY, source],
    queryFn: async (): Promise<UserPage> => {
      if (source === "demo") {
        const users = getDemoWorld().users()
        return toUserPage({
          users: [...users],
          total: users.length
        })
      }
      const wire = await userServiceListUsers()
      return toUserPage(UserServiceListUsersResponse.parse(wire))
    }
  })
}

export function useCreateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (draft: UserDraft) => {
      const wire = await userServiceCreateUser({
        id: draft.id,
        username: draft.username,
        roles: [...draft.roles],
        password: draft.password
      })
      return UserServiceCreateUserResponse.parse(wire)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY })
  })
}

export function useUpdateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, draft }: { readonly id: string, readonly draft: UserDraft }) => {
      const wire = await userServiceUpdateUser({ id }, {
        id,
        username: draft.username,
        roles: [...draft.roles],
        // 空串在后端语义是「不改密码」，这里显式不发该字段，避免把密码清空
        password: draft.password === ""
          ? undefined
          : draft.password
      })
      return UserServiceUpdateUserResponse.parse(wire)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY })
  })
}

export function useDeleteUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const wire = await userServiceDeleteUser({ id })
      return UserServiceDeleteUserResponse.parse(wire)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY })
  })
}
