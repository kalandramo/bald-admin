import type { InboxItem } from "@/shared/api/domain"
import { CheckCheck, Mail, MailOpen, RefreshCw, Search, Trash2 } from "lucide-react"
import { useId, useMemo, useState } from "react"
import { formatDateTime, formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { STATE_LABEL, streamLabel } from "./inbox-labels"
import { countUnread, useInbox, useMarkAllRead, useMarkRead, useRemoveFromInbox } from "./use-inbox"
import { useInboxStream } from "./use-inbox-stream"

/** 只看未读 / 全部。后端无查询参数，筛选在前端做（如实标注）。 */
type Scope = "all" | "unread"

/**
 * 收件箱。
 *
 * 三条决定界面形状的契约事实（均经真起后端实测）：
 *  1. **用户级作用域**：四个入口都按当前用户过滤，越权一律 404（不区分「不存在」与
 *     「不是你的」）。所以页面不提供任何「看别人的收件箱」入口，也不做本地权限判断；
 *  2. **无查询参数、不保证顺序**：筛选与排序都在前端，排序规则在 `toInboxList` 定死；
 *  3. **`mark-status` 只接受 UNREAD / READ**（白名单），DELETED 走删除接口、REVOKED
 *     是发送方语义——所以这里没有「手动标成已撤销」的按钮，只有已读/未读/移除。
 *
 * 实时推送只在实时模式启用；SSE 段默认整段注释掉，没连上时按常态说明，不写错误口吻。
 */
export function InboxPage() {
  const source = useSource()
  const inbox = useInbox()
  const items = useMemo(() => inbox.data ?? [], [inbox.data])
  const [scope, setScope] = useState<Scope>("all")
  const [keyword, setKeyword] = useState("")
  const [pending, setPending] = useState<{ readonly kind: "remove", readonly item: InboxItem } | null>(null)

  const markRead = useMarkRead()
  const markAll = useMarkAllRead()
  const remove = useRemoveFromInbox()
  const writable = source === "live"
  const stream = useInboxStream(writable)

  const unread = countUnread(items)
  const visible = useMemo(() => items.filter((item) => {
    if (scope === "unread" && item.state !== "unread") {
      return false
    }
    const needle = keyword.trim().toLowerCase()
    return needle === ""
      || item.title.toLowerCase().includes(needle)
      || item.content.toLowerCase().includes(needle)
  }), [items, scope, keyword])

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按标题或正文筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：标题 / 正文"
              className="h-9 w-full min-w-0 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber sm:w-64"
            />
          </label>

          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(items.length)}
              {" "}
              条
              {unread > 0 && ` · ${formatInt(unread)} 未读`}
              {scope === "unread" && ` · 显示 ${formatInt(visible.length)}`}
            </span>
            <button
              type="button"
              onClick={() => setScope(scope === "all"
                ? "unread"
                : "all")}
              className="h-8 whitespace-nowrap border border-line px-3 text-xs text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
            >
              {scope === "all"
                ? "只看未读"
                : "看全部"}
            </button>
            <IconButton aria-label="重新读取收件箱" onClick={() => void inbox.refetch()} className="h-8 w-8 shrink-0">
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
            <Button
              variant="ghost"
              className="h-8 shrink-0 whitespace-nowrap px-3 text-xs"
              onClick={() => markAll.mutate(items.filter(item => item.state === "unread").map(item => item.id))}
              disabled={!writable || unread === 0 || markAll.isPending}
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              全部已读
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
          <span className={writable && stream.state === "open"
            ? "text-amber"
            : undefined}
          >
            {writable
              ? streamLabel(stream.state)
              : "演示模式不接入实时推送"}
          </span>
          {writable && stream.pushed > 0 && (
            <span className="num">
              · 本次会话推送并入
              {formatInt(stream.pushed)}
              {" "}
              条
            </span>
          )}
        </div>
        {!writable && (
          <p className="text-xs text-ink-3">演示模式下只读：切到「实时」并登录后可标记已读与移除。</p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {inbox.isPending && <LoadingState label="正在读取收件箱" />}
        {inbox.isError && (
          <ErrorState message={(inbox.error as Error).message} onRetry={() => void inbox.refetch()} />
        )}
        {inbox.isSuccess && visible.length === 0 && (
          <EmptyState>
            {items.length === 0
              ? "收件箱是空的"
              : scope === "unread"
                ? "没有未读消息"
                : `没有匹配「${keyword.trim()}」的消息`}
          </EmptyState>
        )}
        {inbox.isSuccess && visible.length > 0 && (
          <ul className="divide-y divide-line">
            {visible.map(item => (
              <InboxRow
                key={item.id}
                item={item}
                writable={writable}
                busy={markRead.isPending || remove.isPending}
                onRead={() => markRead.mutate(item.id)}
                onRemove={() => setPending({ kind: "remove", item })}
              />
            ))}
          </ul>
        )}
      </div>

      {pending !== null && (
        <RemoveDialog
          item={pending.item}
          busy={remove.isPending}
          error={remove.error !== null
            ? "移除失败——该记录可能不属于当前用户（后端按用户过滤后返回 404）"
            : null}
          onCancel={() => setPending(null)}
          onConfirm={() => remove.mutate(pending.item.id, {
            onSuccess: () => setPending(null)
          })}
        />
      )}
    </div>
  )
}

interface InboxRowProps {
  readonly item: InboxItem
  readonly writable: boolean
  readonly busy: boolean
  readonly onRead: () => void
  readonly onRemove: () => void
}

/**
 * 一行收件记录。未读用实心图标 + 加粗标题，**不只靠颜色**区分（色弱与灰度打印下
 * 颜色不可靠）；`revoked` / `unknown` 状态把「标已读」**禁用**——前者是发送方语义，
 * 后者是脏数据，误标会把问题藏起来；用禁用而不是摘掉按钮，与全仓「写操作从入口
 * 就不可用」的形态一致（也保留可发现的解释位）。
 */
function InboxRow({ item, writable, busy, onRead, onRemove }: InboxRowProps) {
  const markable = writable && item.state === "unread"
  return (
    <li className="flex items-start gap-3 px-5 py-3 transition-colors duration-200 hover:bg-raised">
      <span className="mt-0.5 flex-none text-ink-3" aria-hidden="true">
        {item.state === "unread"
          ? <MailOpen className="size-4 text-amber" />
          : <Mail className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={item.state === "unread"
            ? "text-sm font-semibold text-ink"
            : "text-sm text-ink"}
          >
            {item.title === ""
              ? "（无标题）"
              : item.title}
          </span>
          <span className="border border-line-strong px-1 py-px text-[10px] text-ink-3">
            {STATE_LABEL[item.state]}
          </span>
        </div>
        <p className="mt-0.5 text-sm text-ink-2">{item.content}</p>
        <p className="num mt-0.5 text-xs text-ink-3">
          {item.createdAt !== null
            ? formatDateTime(item.createdAt)
            : "时间未知"}
          {item.senderUserId !== "" && ` · 来自 ${item.senderUserId}`}
        </p>
      </div>
      <div className="flex flex-none items-center gap-1">
        <IconButton
          aria-label={`标为已读：${item.title}`}
          onClick={onRead}
          disabled={!markable || busy}
          className="h-8 w-8"
        >
          <CheckCheck className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton
          aria-label={`从收件箱移除：${item.title}`}
          onClick={onRemove}
          disabled={!writable || busy}
          className="h-8 w-8"
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  )
}

interface RemoveDialogProps {
  readonly item: InboxItem
  readonly busy: boolean
  readonly error: string | null
  readonly onCancel: () => void
  readonly onConfirm: () => void
}

/**
 * 移除确认。**必须说明这是软删**：后端写的是 `status=DELETED` 而不是删行
 * （投递审计痕迹保留），所以文案不能写「永久删除」。
 */
function RemoveDialog({ item, busy, error, onCancel, onConfirm }: RemoveDialogProps) {
  const titleId = useId()
  return (
    <dialog open aria-labelledby={titleId} className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80">
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">从收件箱移除</h2>
        <p className="text-sm text-ink-2">
          确认移除
          {" "}
          <span className="text-ink">
            {item.title === ""
              ? item.id
              : item.title}
          </span>
          ？
        </p>
        <p className="text-xs text-ink-3">
          这是**软删**：后端把该条标记为已移除，投递记录本身保留（供审计），发件人的消息本体不受影响。
        </p>
        {error !== null && <p role="alert" className="text-sm text-alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>取消</Button>
          <Button onClick={onConfirm} disabled={busy}>
            {busy ? "移除中…" : "确认移除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
