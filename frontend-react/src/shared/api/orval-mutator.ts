import type { HttpMethod } from "./http"
import { useSession } from "@/shared/auth/session"
import { sendJson } from "./http"

/**
 * orval 生成 hooks 的请求出口（mutator）。
 *
 * 分工与 shared/api/http.ts 一致，只是校验位置不同：
 *   - 这里只负责传输：token、超时、错误归一（network / http / contract），
 *     与手写契约层的存量调用点是同一份实现（sendJson），错误体形状只有一份；
 *   - 响应校验由调用方用生成的 zod schema 在 select / onSuccess 里做——
 *     schema 来自 src/api/generated/*.zod.ts，不在本文件手写。
 *
 * URL 与方法由 orval 从 OpenAPI 契约生成后传入，这里不拼路径。
 */
export interface OrvalRequestOptions extends Omit<RequestInit, "body"> {
  /** orval 生成的 hooks 用它传 path/query 参数 */
  readonly params?: Record<string, unknown>
  readonly body?: unknown
  readonly timeoutMs?: number
}

/** 只保留标量 query 值：数组按重复键展开是后端网关的约定，未在本仓契约中出现 */
function toQuery(params?: Record<string, unknown>): Record<string, string | number | boolean | undefined> | undefined {
  if (params === undefined) {
    return undefined
  }
  const query: Record<string, string | number | boolean | undefined> = {}
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      query[key] = value
    }
  }
  return query
}

export async function orvalFetch<T>(url: string, options: OrvalRequestOptions = {}): Promise<T> {
  const { params, body, timeoutMs, method, signal } = options
  // orval 生成的 hooks 在调用前就 JSON.stringify 了 body（见 hooks 里的
  // `body: JSON.stringify(request)`）；sendJson 期望的是对象。这里解一层，
  // 不把已序列化的字符串再序列化一次（那会变成「字符串的字符串」）。
  const payload = await sendJson(
    {
      method: (method ?? "GET") as HttpMethod,
      path: url,
      query: toQuery(params),
      body: typeof body === "string"
        ? JSON.parse(body)
        : body,
      timeoutMs,
      signal: signal ?? undefined
    },
    () => useSession.getState().token
  )
  return payload as T
}
