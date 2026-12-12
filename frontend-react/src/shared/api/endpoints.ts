import type {
  AuditPage,
  CurrentUser,
  DistributionItem,
  Overview,
  TokenPair,
  TrendPoint
} from "./domain"
import type { HttpClient } from "./http"
import { z } from "zod"
import {
  auditListSchema,
  distributionSchema,
  loginTrendSchema,
  overviewSchema,
  tokenPairSchema,
  whoAmISchema
} from "./contract"
import { toAuditPage, toCurrentUser, toDistribution, toOverview, toTokenPair, toTrend } from "./mapping"

export interface LoginInput {
  readonly username: string
  readonly password: string
}

/** 审计过滤：非空即精确过滤，与服务端语义一致 */
export interface AuditFilter {
  readonly category?: string
  readonly subject?: string
  readonly object?: string
  readonly action?: string
  readonly result?: string
  readonly ip?: string
}

export interface AuditListParams extends AuditFilter {
  readonly pageSize: number
  /** 上一页返回的 nextToken，首页为 null */
  readonly token?: string | null
}

export interface BaldAdminApi {
  login: (input: LoginInput) => Promise<TokenPair>
  /** 传 token 表示用它换用户信息（登录流程）；不传则用会话里的 token */
  whoAmI: (token?: string) => Promise<CurrentUser>
  /** 吊销当前 token。失败不阻断本地登出，由调用方兜底 */
  logout: () => Promise<void>
  overview: () => Promise<Overview>
  loginTrend: (days: number) => Promise<TrendPoint[]>
  operationActions: () => Promise<DistributionItem[]>
  loginStatus: () => Promise<DistributionItem[]>
  auditEvents: (params: AuditListParams) => Promise<AuditPage>
}

/** 端点清单的来源是 proto 的 google.api.http 注解（backend/api/protos） */
export function createApi(request: HttpClient): BaldAdminApi {
  return {
    async login(input) {
      const wire = await request({
        method: "POST",
        path: "/v1/login",
        body: input,
        schema: tokenPairSchema
      })
      return toTokenPair(wire)
    },
    async whoAmI(token) {
      return toCurrentUser(await request({ path: "/v1/auth/whoami", schema: whoAmISchema, token }))
    },
    async logout() {
      await request({
        method: "POST",
        path: "/v1/auth/logout",
        schema: z.object({
          message: z.string().default("")
        })
      })
    },
    async overview() {
      return toOverview(await request({ path: "/v1/dashboard/overview", schema: overviewSchema }))
    },
    async loginTrend(days) {
      const wire = await request({
        path: "/v1/dashboard/login-trend",
        query: { days },
        schema: loginTrendSchema
      })
      return toTrend(wire)
    },
    async operationActions() {
      const wire = await request({ path: "/v1/dashboard/operation-actions", schema: distributionSchema })
      return toDistribution(wire)
    },
    async loginStatus() {
      const wire = await request({ path: "/v1/dashboard/login-status", schema: distributionSchema })
      return toDistribution(wire)
    },
    async auditEvents(params) {
      const wire = await request({
        path: "/v1/audit",
        query: {
          "category": params.category,
          "subject": params.subject,
          "object": params.object,
          "action": params.action,
          "result": params.result,
          "ip": params.ip,
          // 分页参数用 gateway 约定的点号形式，游标取自上一页的 meta.next_token
          "paging.page_size": params.pageSize,
          "paging.token": params.token
        },
        schema: auditListSchema
      })
      return toAuditPage(wire)
    }
  }
}
