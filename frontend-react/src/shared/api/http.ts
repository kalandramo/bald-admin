import { z } from "zod"

/**
 * 请求失败的判别联合。页面按 kind 分支：network 是后端不可达或超时，
 * http 是后端给了错误响应（带状态码与 reason），contract 是响应与契约不符。
 */
export type ApiError
  = | { readonly kind: "network", readonly message: string }
    | { readonly kind: "http", readonly status: number, readonly message: string, readonly reason: string | null }
    | { readonly kind: "contract", readonly message: string }

export class ApiFailure extends Error {
  readonly detail: ApiError

  constructor(detail: ApiError) {
    super(detail.message)
    this.name = "ApiFailure"
    this.detail = detail
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiFailure && error.detail.kind === "http" && error.detail.status === 401
}

/** 统一错误响应体：google.rpc.Status 的 JSON 形态，程序化出口是 details[0].reason */
const errorBodySchema = z.object({
  code: z.number().optional(),
  message: z.string().optional(),
  details: z.array(z.object({
    reason: z.string().optional()
  })).optional()
})

export interface RequestOptions<T> {
  readonly method?: "GET" | "POST"
  readonly path: string
  readonly query?: Readonly<Record<string, string | number | null | undefined>>
  readonly body?: unknown
  readonly schema: z.ZodType<T>
  readonly timeoutMs?: number
  /** 显式 token，覆盖从会话里取的值（登录流程里拿 token 换用户信息时用） */
  readonly token?: string
}

export interface HttpClientOptions {
  /** 默认同源相对路径；测试里指向本地起的真实 HTTP 服务 */
  readonly baseUrl?: string
}

export type HttpClient = <T>(options: RequestOptions<T>) => Promise<T>

const DEFAULT_TIMEOUT_MS = 8000

function parseJson(text: string): unknown {
  if (text === "") {
    return undefined
  }
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function buildUrl(baseUrl: string, path: string, query: RequestOptions<unknown>["query"]): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value))
    }
  }
  const search = params.toString()
  return search === ""
    ? `${baseUrl}${path}`
    : `${baseUrl}${path}?${search}`
}

/**
 * 最薄的 fetch 封装：注入 token、超时、把失败归一成 ApiFailure、用 schema 校验响应。
 * 不在这里做登出跳转之类的副作用，那是会话层的事。
 */
export function createHttpClient(getToken: () => string | null, options: HttpClientOptions = {}): HttpClient {
  const baseUrl = options.baseUrl ?? ""

  return async function request<T>(requestOptions: RequestOptions<T>): Promise<T> {
    const token = requestOptions.token ?? getToken()
    const headers = new Headers({ Accept: "application/json" })
    if (requestOptions.body !== undefined) {
      headers.set("Content-Type", "application/json")
    }
    if (token !== null) {
      headers.set("Authorization", `Bearer ${token}`)
    }

    let response: Response
    try {
      response = await fetch(buildUrl(baseUrl, requestOptions.path, requestOptions.query), {
        method: requestOptions.method ?? "GET",
        headers,
        body: requestOptions.body === undefined
          ? undefined
          : JSON.stringify(requestOptions.body),
        signal: AbortSignal.timeout(requestOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      })
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === "TimeoutError"
      throw new ApiFailure({
        kind: "network",
        message: timedOut ? "请求超时" : "无法连接后端服务"
      })
    }

    const payload = parseJson(await response.text())

    if (!response.ok) {
      const parsed = errorBodySchema.safeParse(payload)
      const body = parsed.success ? parsed.data : undefined
      throw new ApiFailure({
        kind: "http",
        status: response.status,
        message: body?.message ?? `请求失败（HTTP ${response.status}）`,
        reason: body?.details?.[0]?.reason ?? null
      })
    }

    const result = requestOptions.schema.safeParse(payload)
    if (!result.success) {
      const issue = result.error.issues[0]
      const where = issue === undefined
        ? ""
        : `（${issue.path.join(".")}）`
      throw new ApiFailure({ kind: "contract", message: `接口返回与契约不符${where}` })
    }
    return result.data
  }
}
