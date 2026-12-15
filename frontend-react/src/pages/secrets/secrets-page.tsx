import type { SecretRecord } from "@/shared/api/domain"
import { Eye, EyeOff, KeyRound, RefreshCw, Search, ShieldAlert, Trash2 } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { ApiFailure } from "@/shared/api/http"
import { maskSecret } from "@/shared/api/mapping"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { useDeleteSecret, useSecret } from "./use-secrets"

/**
 * 机密管理页。**这是唯一一个「没有列表」的页面**，不是偷懒：
 *
 *   1. 机密是受限资源——契约只有 Get / Delete（`GET /v1/secret` 实测 404），
 *      不可枚举是后端的访问姿态。页面因此只能「按 ID 检索」，并把这条写进说明，
 *      免得用户以为是漏做了列表。
 *   2. **跨租户返回 404 而不是 403**：后端刻意不透露「别租户里有这条」。所以文案
 *      不能说「无权限」，只能说「不存在，或不属于当前租户」。
 *   3. 响应里带 `content` 明文（后端不遮罩），遮罩发生在展示层：默认只给首尾各
 *      两字符 + 固定长度星号（不按真实长度铺，免得连密钥长度一起泄露），并且
 *      **切换 ID 时自动收回**——避免「上一把钥匙还开着」。
 *   4. `viewer` 是本次读取的操作者（审计语义），后端在响应里回填，页面如实展示。
 */
function readErrorCopy(error: Error | null): string | null {
  if (error === null) {
    return null
  }
  if (error instanceof ApiFailure && error.detail.kind === "http") {
    switch (error.detail.reason) {
      case "secret/not_found":
        // 契约事实：跨租户与不存在同码同文案（后端刻意如此），别写成「无权限」
        return "不存在该机密，或它不属于当前租户"
      case "demo/read_only":
        return "演示模式下不支持删除；切到「实时」并登录后再试"
      default:
        return error.detail.message
    }
  }
  return error.message
}

export function SecretsPage() {
  const source = useSource()
  const writable = source === "live"
  const [input, setInput] = useState("")
  const [queryId, setQueryId] = useState("")
  // 记住「哪一条被显示过」而不是一个裸 bool：换 ID 时它自然不等于新 id，
  // 遮罩自动回来——不需要 effect 里 setState（那条 lint 警告就是这么来的）。
  const [revealedId, setRevealedId] = useState("")
  const secret = useSecret(queryId)

  const record = secret.data ?? null
  const revealed = record !== null && revealedId === record.id
  const errorCopy = secret.isError
    ? readErrorCopy(secret.error)
    : null

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">机密管理</h1>

      <div className="flex flex-col gap-2">
        <form
          className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4"
          onSubmit={(event) => {
            event.preventDefault()
            setQueryId(input.trim())
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-none">
            <span className="text-xs text-ink-3">机密 ID（受限资源按 ID 检索，无列表）</span>
            <span className="flex items-center gap-2">
              <KeyRound className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <input
                value={input}
                onChange={event => setInput(event.target.value)}
                placeholder="如 s-db-pwd"
                aria-label="机密 ID"
                className="h-9 w-full border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber sm:w-64"
              />
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Button type="submit" className="h-9 shrink-0 px-3 text-xs whitespace-nowrap" disabled={input.trim() === ""}>
              <Search className="size-4" aria-hidden="true" />
              查询
            </Button>
            <IconButton
              aria-label="重新读取当前机密"
              onClick={() => void secret.refetch()}
              className="h-9 w-9 shrink-0"
              disabled={queryId === "" || secret.isFetching}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
        </form>

        {!writable && (
          <p className="text-xs text-ink-3">
            演示模式下可查询演示机密（s-db-pwd / s-api-key），删除不可用。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {queryId === "" && (
          <EmptyState>
            输入机密 ID 后查询。机密是受限资源：只有知道 ID 才拿得到，页面不提供列表。
          </EmptyState>
        )}
        {queryId !== "" && secret.isPending && <LoadingState label="正在读取机密" />}
        {queryId !== "" && errorCopy !== null && (
          <ErrorState message={errorCopy} onRetry={() => void secret.refetch()} />
        )}
        {record !== null && (
          <SecretDetail
            record={record}
            revealed={revealed}
            writable={writable}
            onToggleReveal={() => setRevealedId(revealed ? "" : record.id)}
            onDeleted={() => {
              setInput("")
              setQueryId("")
            }}
          />
        )}
      </div>
    </div>
  )
}

interface SecretDetailProps {
  readonly record: SecretRecord
  readonly revealed: boolean
  readonly writable: boolean
  readonly onToggleReveal: () => void
  readonly onDeleted: () => void
}

function SecretDetail({ record, revealed, writable, onToggleReveal, onDeleted }: SecretDetailProps) {
  return (
    <div className="flex flex-col">
      <div className="panel-head px-5 py-3">
        <span className="panel-title">
          {record.name === ""
            ? record.id
            : record.name}
        </span>
        <span className="panel-meta">
          <span className="num">{record.id}</span>
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <dt className="text-xs text-ink-3">机密内容</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {/* 默认只给遮罩串；reveal 之后才出现明文，且用等宽字体便于核对 */}
          <code className="num break-all text-sm text-ink">
            {revealed
              ? record.content
              : maskSecret(record.content)}
          </code>
          <Button variant="ghost" className="h-8 shrink-0 px-2.5 text-xs whitespace-nowrap" onClick={onToggleReveal}>
            {revealed
              ? <EyeOff className="size-3.5" aria-hidden="true" />
              : <Eye className="size-3.5" aria-hidden="true" />}
            {revealed ? "隐藏" : "显示"}
          </Button>
        </dd>

        <dt className="text-xs text-ink-3">归属租户</dt>
        <dd className="num text-sm text-ink-2">
          {record.tenantId === ""
            ? "—"
            : record.tenantId}
        </dd>

        <dt className="text-xs text-ink-3">本次读取者</dt>
        <dd className="text-sm text-ink-2">
          {record.viewer === ""
            ? "—"
            : record.viewer}
          <span className="ml-2 text-xs text-ink-3">（后端回填的审计语义）</span>
        </dd>
      </dl>

      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
        <DeleteButton record={record} writable={writable} onDeleted={onDeleted} />
        <span className="text-xs text-ink-3">
          删除需要 admin；viewer 会得到 403，跨租户读取得到 404（后端不透露别租户有无该条）。
        </span>
      </div>
    </div>
  )
}

interface DeleteButtonProps {
  readonly record: SecretRecord
  readonly writable: boolean
  readonly onDeleted: () => void
}

function DeleteButton({ record, writable, onDeleted }: DeleteButtonProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        className={`h-8 shrink-0 px-3 text-xs whitespace-nowrap${writable ? " text-alert" : ""}`}
        disabled={!writable}
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-3.5" aria-hidden="true" />
        删除机密
      </Button>
      {open && (
        <DeleteDialog
          record={record}
          onClose={() => setOpen(false)}
          onDeleted={() => {
            setOpen(false)
            onDeleted()
          }}
        />
      )}
    </>
  )
}

interface DeleteDialogProps {
  readonly record: SecretRecord
  readonly onClose: () => void
  readonly onDeleted: () => void
}

/**
 * 删除确认。导出成独立组件是为了能被单独渲染成判据：演示模式下删除入口是禁用的
 * （写操作从入口就不可用），整页测试点不开它，而它的文案恰恰最需要被钉住。
 */
export function DeleteDialog({ record, onClose, onDeleted }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeleteSecret()
  const titleId = useId()

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const errorCopy = readErrorCopy(remove.error)

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">删除机密</h2>
        <p className="flex items-start gap-2 text-sm text-ink-2">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-alert" aria-hidden="true" />
          <span>
            确认删除
            {" "}
            <span className="text-ink">
              {record.name === ""
                ? record.id
                : record.name}
            </span>
            {" "}
            （
            <span className="num">{record.id}</span>
            ）？
            删除不可撤销，且会立刻清掉该条目的读缓存。
          </span>
        </p>
        {errorCopy !== null && <p role="alert" className="text-sm text-alert">{errorCopy}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            variant="ghost"
            type="button"
            className="text-alert"
            disabled={remove.isPending}
            onClick={() => remove.mutate(record.id, { onSuccess: onDeleted })}
          >
            {remove.isPending ? "正在删除" : "确认删除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
