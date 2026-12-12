import type { AuditEvent } from "@/shared/api/domain"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Copy, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { AUDIT_CATEGORY_OPTIONS, AUDIT_RESULT_OPTIONS } from "@/app/router"
import { api } from "@/shared/api/client"
import { getDemoWorld } from "@/shared/demo/instance"
import { formatDateTime, formatInt, formatLatency } from "@/shared/lib/format"
import { actionLabel, categoryLabel, objectLabel, resultLabel } from "@/shared/lib/labels"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { ResultMark } from "@/shared/ui/result-mark"
import { ErrorState, LoadingState } from "@/shared/ui/states"

const PAGE_SIZE = 30

interface PageState {
  readonly page: number
  readonly token: string | null
}

/**
 * 审计页：过滤条件进 URL（可分享、前进后退可用），游标分页，详情用原生 dialog。
 */
export function AuditPage() {
  const source = useSource()
  const search = useSearch({ from: "/app/audit" })
  // useNavigate 的 from 要完整 path；useSearch 的 from 要路由 id（/app/audit）——TanStack 两处口径不同
  const navigate = useNavigate({ from: "/audit" })
  const [cursorStack, setCursorStack] = useState<PageState[]>([
    { page: 1, token: null }
  ])
  const current = cursorStack[cursorStack.length - 1] ?? { page: 1, token: null }
  const [events, setEvents] = useState<readonly AuditEvent[]>([])
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [errorMessage, setErrorMessage] = useState("")
  const [reloadKey, setReloadKey] = useState(0)
  const [detail, setDetail] = useState<AuditEvent | null>(null)

  useEffect(() => {
    document.title = "审计 · bald-admin"
  }, [])

  // URL 条件一变回到第一页
  useEffect(() => {
    setCursorStack([
      { page: 1, token: null }
    ])
  }, [
    source,
    search.category,
    search.result,
    search.subject
  ])

  useEffect(() => {
    let cancelled = false
    setStatus("loading")
    const filters = {
      category: search.category === "all"
        ? undefined
        : search.category,
      result: search.result === "all"
        ? undefined
        : search.result,
      subject: search.subject === ""
        ? undefined
        : search.subject
    }
    const load = source === "demo"
      ? Promise.resolve(getDemoWorld().auditPage(filters, current.token, PAGE_SIZE))
      : api.auditEvents({ ...filters, pageSize: PAGE_SIZE, token: current.token })

    load
      .then((page) => {
        if (cancelled) {
          return
        }
        setEvents(page.events)
        setNextToken(page.nextToken)
        setTotal(page.total)
        setStatus("ready")
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return
        }
        setErrorMessage(error instanceof Error
          ? error.message
          : "加载失败")
        setStatus("error")
      })
    return () => {
      cancelled = true
    }
  }, [
    source,
    search.category,
    search.result,
    search.subject,
    current.token,
    reloadKey
  ])

  function setSearch(next: Partial<typeof search>): void {
    void navigate({
      search: previous => ({
        ...previous,
        ...next
      })
    })
  }

  function nextPage(): void {
    if (nextToken === null) {
      return
    }
    setCursorStack(stack => [
      ...stack,
      { page: stack.length + 1, token: nextToken }
    ])
  }

  function prevPage(): void {
    setCursorStack((stack) => {
      if (stack.length <= 1) {
        return stack
      }
      const copy = [...stack]
      copy.pop()
      return copy
    })
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-3 p-3">
      <h1 className="sr-only">审计日志</h1>

      <form
        className="panel flex-row flex-wrap items-end gap-x-4 gap-y-3 border-b-0 px-5 py-3"
        onSubmit={event => event.preventDefault()}
      >
        <Field label="分类">
          <select
            value={search.category}
            onChange={event => setSearch({
              category: pick(AUDIT_CATEGORY_OPTIONS, event.target.value)
            })}
            className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink"
          >
            <option value="all">全部</option>
            <option value="login">登录</option>
            <option value="operation">操作</option>
            <option value="api">接口</option>
            <option value="data_access">数据访问</option>
            <option value="permission">权限变更</option>
          </select>
        </Field>
        <Field label="结果">
          <select
            value={search.result}
            onChange={event => setSearch({
              result: pick(AUDIT_RESULT_OPTIONS, event.target.value)
            })}
            className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink"
          >
            <option value="all">全部</option>
            <option value="allow">允许</option>
            <option value="deny">拒绝</option>
            <option value="error">错误</option>
          </select>
        </Field>
        <Field label="主体">
          <SearchBox value={search.subject ?? ""} onCommit={subject => setSearch({ subject })} />
        </Field>
        <div className="ml-auto flex items-center gap-3">
          {total !== null && (
            <span className="num text-xs text-ink-3">
              共
              {formatInt(total)}
              {" "}
              条
            </span>
          )}
          <button
            type="reset"
            onClick={() => setSearch({ category: "all", result: "all", subject: "" })}
            className="text-sm text-ink-2 transition-colors duration-200 ease-out-quart hover:text-ink"
          >
            重置
          </button>
        </div>
      </form>

      <div className="panel min-h-0 overflow-auto">
        {status === "loading" && <LoadingState label="正在读取审计" />}
        {status === "error" && (
          <ErrorState message={errorMessage} onRetry={() => setReloadKey(key => key + 1)} />
        )}
        {status === "ready" && (
          events.length === 0
            ? (
                <p className="px-5 py-6 text-sm text-ink-3">没有符合当前条件的审计记录</p>
              )
            : (
                <table className="w-full min-w-[56rem] border-collapse text-sm">
                  <caption className="sr-only">审计记录列表，按时间倒序</caption>
                  <thead className="sticky top-0">
                    <tr className="text-left">
                      <Th>时间</Th>
                      <Th>分类</Th>
                      <Th>主体</Th>
                      <Th>操作</Th>
                      <Th>结果</Th>
                      <Th>来源 IP</Th>
                      <Th>耗时</Th>
                      <Th>
                        <span className="sr-only">详情</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map(event => (
                      <tr key={event.id} className="border-t border-line/70 transition-colors duration-150 hover:bg-raised">
                        <Td className="num whitespace-nowrap">
                          {event.time !== null
                            ? formatDateTime(event.time)
                            : "—"}
                        </Td>
                        <Td>{categoryLabel(event.category)}</Td>
                        <Td className="max-w-40 truncate" title={event.subject}>
                          {event.subject !== ""
                            ? event.subject
                            : "匿名"}
                        </Td>
                        <Td>
                          {actionLabel(event.action)}
                          <span className="ml-1.5 text-ink-3">
                            {event.object !== ""
                              ? objectLabel(event.object)
                              : ""}
                          </span>
                        </Td>
                        <Td><ResultMark result={event.result} /></Td>
                        <Td className="num">
                          {event.ip !== ""
                            ? event.ip
                            : "—"}
                        </Td>
                        <Td className="num">
                          {event.category === "api" && event.http !== null
                            ? formatLatency(event.http.latencyMs)
                            : "—"}
                        </Td>
                        <Td>
                          <button
                            type="button"
                            onClick={() => setDetail(event)}
                            className="text-amber underline-offset-4 transition-colors duration-150 hover:text-ink hover:underline"
                          >
                            详情
                          </button>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      <nav aria-label="分页" className="flex items-center justify-between gap-3 text-sm text-ink-3">
        <span className="num">
          第
          {current.page}
          {" 页"}
          {source === "demo" && "（演示数据）"}
        </span>
        <div className="flex gap-2">
          <Button variant="ghost" className="h-9" disabled={current.page === 1} onClick={prevPage}>上一页</Button>
          <Button variant="ghost" className="h-9" disabled={nextToken === null || status !== "ready"} onClick={nextPage}>下一页</Button>
        </div>
      </nav>

      {detail !== null && <AuditDetail event={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}

/** select 的值回落到第一个选项：不在选项里的值不会进 URL */
function pick<T extends string>(options: readonly T[], value: string): T {
  for (const option of options) {
    if (option === value) {
      return option
    }
  }
  const [first] = options
  if (first === undefined) {
    throw new Error("pick: empty options")
  }
  return first
}

function Field({ label, children }: { readonly label: string, readonly children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-ink-3">
      {label}
      {children}
    </label>
  )
}

/** 主体输入：停顿 500ms 再提交到 URL，避免每敲一个字符换一次查询 */
function SearchBox({ value, onCommit }: { readonly value: string, readonly onCommit: (value: string) => void }) {
  const [text, setText] = useState(value)

  useEffect(() => {
    setText(value)
  }, [value])

  useEffect(() => {
    if (text === value) {
      return
    }
    const timer = setTimeout(onCommit, 500, text)
    return () => clearTimeout(timer)
  }, [text, value, onCommit])

  return (
    <input
      type="search"
      value={text}
      onChange={event => setText(event.target.value)}
      placeholder="如 admin"
      aria-label="按主体过滤"
      className="h-9 w-40 border border-line-strong bg-ground px-2.5 text-sm text-ink"
    />
  )
}

function Th({ children }: { readonly children: React.ReactNode }) {
  return (
    <th scope="col" className="border-b border-line-strong bg-surface px-4 py-2.5 text-left font-display text-xs font-semibold text-ink-2">
      {children}
    </th>
  )
}

function Td({ children, className = "", title }: { readonly children: React.ReactNode, readonly className?: string, readonly title?: string }) {
  return <td title={title} className={`px-4 py-2 text-ink-2 ${className}`}>{children}</td>
}

function AuditDetail({ event, onClose }: { readonly event: AuditEvent, readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  async function copy(label: string, value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setTimeout(() => setCopied(current => current === label
        ? null
        : current), 1500)
    } catch {
      // 剪贴板不可用时静默：文字本身可选
    }
  }

  const rows: readonly (readonly [string, React.ReactNode])[] = [
    ["ID", event.id],
    [
      "时间",
      event.time !== null
        ? formatDateTime(event.time)
        : "—"
    ],
    ["分类", `${categoryLabel(event.category)}（${event.category}）`],
    [
      "结果",
      resultLabel(event.result)
    ],
    [
      "主体",
      event.subject !== ""
        ? event.subject
        : "匿名"
    ],
    [
      "对象",
      event.object !== ""
        ? `${objectLabel(event.object)}（${event.object}）`
        : "—"
    ],
    [
      "动作",
      event.action !== ""
        ? `${actionLabel(event.action)}（${event.action}）`
        : "—"
    ],
    [
      "错误",
      event.error !== ""
        ? event.error
        : "无"
    ],
    ...(event.category === "api" && event.http !== null
      ? [
          ["接口", `${event.http.method} ${event.http.path} → ${event.http.statusCode}（${formatLatency(event.http.latencyMs)}）`] as const
        ]
      : []),
    ...(event.category === "login"
      ? [
          [
            "会话",
            event.sessionId !== ""
              ? event.sessionId
              : "—"
          ] as const,
          [
            "MFA",
            event.mfaStatus !== ""
              ? event.mfaStatus
              : "未参与"
          ] as const
        ]
      : []),
    ...(event.category === "data_access"
      ? [
          [
            "数据表",
            event.tableName !== ""
              ? event.tableName
              : "—"
          ] as const,
          [
            "数据源",
            event.dataSource !== ""
              ? event.dataSource
              : "—"
          ] as const,
          [
            "DB 用户",
            event.dbUser !== ""
              ? event.dbUser
              : "—"
          ] as const,
          [
            "SQL",
            event.sqlText !== ""
              ? event.sqlText
              : "—"
          ] as const,
          [
            "影响行数",
            String(event.affectedRows)
          ] as const
        ]
      : []),
    [
      "IP",
      event.ip !== ""
        ? event.ip
        : "—"
    ],
    [
      "User-Agent",
      event.userAgent !== ""
        ? event.userAgent
        : "—"
    ]
  ]

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="m-auto w-[min(40rem,92vw)] border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
      aria-labelledby="audit-detail-title"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 id="audit-detail-title" className="font-display text-base font-semibold">审计记录详情</h2>
        <IconButton aria-label="关闭详情" onClick={() => dialogRef.current?.close()}>
          <X className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-2 px-5 py-4 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-3">{label}</dt>
            <dd className="min-w-0 break-words text-ink-2">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
        {event.requestId !== "" && (
          <Button variant="ghost" className="h-8 text-xs" onClick={() => void copy("request", event.requestId)}>
            <Copy className="size-3.5" aria-hidden="true" />
            {copied === "request"
              ? "已复制"
              : "复制 Request ID"}
          </Button>
        )}
        {event.traceId !== "" && (
          <Button variant="ghost" className="h-8 text-xs" onClick={() => void copy("trace", event.traceId)}>
            <Copy className="size-3.5" aria-hidden="true" />
            {copied === "trace"
              ? "已复制"
              : "复制 Trace ID"}
          </Button>
        )}
      </div>
    </dialog>
  )
}
