import type { PositionDraft } from "./use-positions"
import type { PositionKind, PositionRecord } from "@/shared/api/domain"
import { Pencil, Plus, RefreshCw, Search, Star, Trash2 } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { ApiFailure } from "@/shared/api/http"
import { formatInt } from "@/shared/lib/format"
import { useSource } from "@/shared/source/queries"
import { Button, IconButton } from "@/shared/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui/states"
import { TextField } from "@/shared/ui/text-field"
import { useOrgUnitIndex } from "../org/use-org-units"
import { countReportsTo, useCreatePosition, useDeletePosition, usePositions, useUpdatePosition } from "./use-positions"

/**
 * 职位管理页。**平表 + 两个引用**（所属组织 / 汇报上级），这与组织页的树、任务页的
 * 状态机都不同，三处必须在界面上如实交代：
 *
 *   1. **数值与布尔字段「改成 0/false」要靠 `*_set` 位**：契约声明了
 *      headcount_set / sort_order_set / level_set / is_key_position_set，本页提交时
 *      全部带上——否则 0 不生效、关键岗位标记根本改不了（那是 2026-12-15 修掉的
 *      静默失效）。页面在编辑框里说明这一点，避免用户以为「填了就该生效」。
 *   2. **删除没有约束**：不像组织单元会拒绝「有子节点」，这里删掉一个职位后，
 *      原本汇报给它的职位会留下**悬挂引用**。确认框在点下去之前就说明，并给出
 *      当前汇报人数。
 *   3. **所属组织是引用**：创建时后端校验存在（不存在 → 400），更新时不校验——
 *      所以下拉只给真实存在的 code，不做手填。
 */
const KIND_OPTIONS: readonly { readonly value: PositionKind, readonly label: string }[] = [
  { value: "regular", label: "普通" },
  { value: "leader", label: "技术带头人" },
  { value: "manager", label: "管理者" },
  { value: "intern", label: "实习" },
  { value: "contract", label: "外包/合同" },
  { value: "other", label: "其他" }
]

function kindLabel(kind: PositionKind): string {
  return KIND_OPTIONS.find(option => option.value === kind)?.label ?? "未知"
}

/**
 * 写入错误 → 可执行的下一步。两条来自实测的语义：
 *   - `org/invalid_request` + "org unit not found"：所属组织不存在（创建时校验、更新时不校验）；
 *   - `org/conflict`：code 已被占用（业务主键）。
 */
function writeErrorMessage(error: Error | null): string | null {
  if (error === null) {
    return null
  }
  if (error instanceof ApiFailure && error.detail.kind === "http") {
    if (error.detail.reason === "org/invalid_request" && error.detail.message.includes("org unit not found")) {
      return `${error.detail.message}——所属组织单元不存在，请从下拉里选一个真实存在的`
    }
    if (error.detail.reason === "org/conflict") {
      return `${error.detail.message}——编码已被占用（它是业务主键，不能重复）`
    }
    return error.detail.message
  }
  return error.message
}

export function PositionsPage() {
  const source = useSource()
  const writable = source === "live"
  const list = usePositions()
  const [keyword, setKeyword] = useState("")
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<PositionRecord | null>(null)
  const [removing, setRemoving] = useState<PositionRecord | null>(null)

  // useMemo 包一层：直接写 `list.data?.items ?? []` 每次渲染都是新数组，
  // 会让下面 filtered 的依赖每轮都变（lint 的 react/exhaustive-deps 就是在说这个）。
  const rows = useMemo(() => list.data?.items ?? [], [list.data])
  const filtered = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    if (needle === "") {
      return rows
    }
    return rows.filter(item =>
      item.code.toLowerCase().includes(needle)
      || item.name.toLowerCase().includes(needle)
      || item.orgUnitName.toLowerCase().includes(needle)
      || item.reportsToName.toLowerCase().includes(needle)
      || item.jobFamily.toLowerCase().includes(needle)
    )
  }, [rows, keyword])

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 p-3">
      <h1 className="sr-only">职位管理</h1>

      <div className="flex flex-col gap-2">
        <div className="panel flex-col gap-2 border-b-0 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="sr-only">按编码、名称、组织、上级或序列筛选</span>
            <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="筛选：编码 / 名称 / 组织 / 上级"
              className="h-9 w-full min-w-0 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber sm:w-64"
            />
          </label>
          <span className="text-xs text-ink-3">客户端筛选（该接口无查询参数）</span>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <span className="num text-xs text-ink-3">
              共
              {" "}
              {formatInt(list.data?.total ?? 0)}
              {" 个职位"}
              {keyword.trim() !== "" && ` · 显示 ${formatInt(filtered.length)}`}
            </span>
            <IconButton
              aria-label="重新读取职位"
              onClick={() => void list.refetch()}
              className="h-8 w-8"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </IconButton>
            <Button
              variant={writable
                ? "primary"
                : "ghost"}
              className="h-9 whitespace-nowrap"
              onClick={() => setCreating(true)}
              disabled={!writable}
            >
              <Plus className="size-4" aria-hidden="true" />
              新建职位
            </Button>
          </div>
        </div>

        {!writable && (
          <p className="px-5 text-xs text-ink-3">
            演示模式下只读：切换到「实时」并登录后可以新建、编辑与删除。
          </p>
        )}
      </div>

      <div className="panel min-h-0 overflow-auto">
        {list.isPending && <LoadingState label="正在读取职位" />}
        {list.isError && (
          <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
        )}
        {list.data !== undefined && (
          filtered.length === 0
            ? (
                <EmptyState>
                  {keyword.trim() === ""
                    ? "还没有职位"
                    : `没有匹配「${keyword.trim()}」的职位`}
                </EmptyState>
              )
            : (
                <table className="w-full min-w-[52rem] border-collapse text-sm">
                  <caption className="sr-only">职位列表（所属组织与汇报上级由后端回填名称）</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-ink-3">
                      <th scope="col" className="px-3 py-2 font-normal">名称 / 编码</th>
                      <th scope="col" className="px-3 py-2 font-normal">类型</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 font-normal">编制</th>
                      <th scope="col" className="px-3 py-2 font-normal">所属组织</th>
                      <th scope="col" className="px-3 py-2 font-normal">汇报上级</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 font-normal">序列 / 职级</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(item => (
                      <tr key={item.id} className="border-b border-line/60 align-top">
                        <td className="px-3 py-2">
                          <div className="flex items-start gap-1.5">
                            {item.isKeyPosition && (
                              <Star
                                className="mt-0.5 size-3.5 shrink-0 text-amber"
                                aria-label="关键岗位"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="whitespace-nowrap text-ink">
                                {item.name === ""
                                  ? item.code
                                  : item.name}
                              </div>
                              <div className="num truncate text-xs text-ink-3">{item.code}</div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <span className="border border-line-strong px-1.5 py-0.5 text-xs text-ink-2">{kindLabel(item.kind)}</span>
                          {!item.enabled && (
                            <span className="ml-1 border border-line-strong px-1.5 py-0.5 text-xs text-ink-3">停用</span>
                          )}
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2 text-ink-2">{formatInt(item.headcount)}</td>
                        <td className="px-3 py-2 text-ink-2">
                          {item.orgUnitCode === ""
                            ? <span className="text-xs text-ink-3">未分配</span>
                            : (
                                <span className="whitespace-nowrap">
                                  {item.orgUnitName === ""
                                    ? item.orgUnitCode
                                    : item.orgUnitName}
                                  <span className="num ml-1 text-xs text-ink-3">{item.orgUnitCode}</span>
                                </span>
                              )}
                        </td>
                        <td className="px-3 py-2 text-ink-2">
                          {item.reportsToCode === ""
                            ? <span className="text-xs text-ink-3">—</span>
                            : (
                                <span className="whitespace-nowrap">
                                  {item.reportsToName === ""
                                    ? item.reportsToCode
                                    : item.reportsToName}
                                </span>
                              )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-ink-3">
                          {item.jobFamily === ""
                            ? "—"
                            : item.jobFamily}
                          {item.jobGrade !== "" && (
                            <span className="num ml-1">{item.jobGrade}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton
                              aria-label={`编辑${item.name === ""
                                ? item.code
                                : item.name}`}
                              onClick={() => setEditing(item)}
                              disabled={!writable}
                              className="h-7 w-7"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              aria-label={`删除${item.name === ""
                                ? item.code
                                : item.name}`}
                              onClick={() => setRemoving(item)}
                              disabled={!writable}
                              className="h-7 w-7"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
        )}
      </div>

      {creating && (
        <PositionFormDialog mode="create" onClose={() => setCreating(false)} />
      )}
      {editing !== null && (
        <PositionFormDialog
          mode="edit"
          initial={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {removing !== null && (
        <DeleteDialog
          node={removing}
          reportsCount={countReportsTo(rows, removing.code)}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

interface PositionFormDialogProps {
  readonly mode: "create" | "edit"
  readonly initial?: PositionRecord
  readonly onClose: () => void
}

function PositionFormDialog({ mode, initial, onClose }: PositionFormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formId = useId()
  const create = useCreatePosition()
  const update = useUpdatePosition()
  const pending = mode === "create"
    ? create.isPending
    : update.isPending
  const failure = mode === "create"
    ? create.error
    : update.error

  // 所属组织候选（BFS 摊平，见 useOrgUnitIndex 的注释）；汇报上级候选取当前职位列表
  const orgs = useOrgUnitIndex(true)
  const positions = usePositions()

  const [code, setCode] = useState(initial?.code ?? "")
  const [name, setName] = useState(initial?.name ?? "")
  const [kind, setKind] = useState<PositionKind>(initial?.kind ?? "regular")
  const [enabled, setEnabled] = useState(initial?.enabled ?? true)
  const [headcount, setHeadcount] = useState(String(initial?.headcount ?? 0))
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [level, setLevel] = useState(String(initial?.level ?? 0))
  const [isKey, setIsKey] = useState(initial?.isKeyPosition ?? false)
  const [orgUnit, setOrgUnit] = useState(initial?.orgUnitCode ?? "")
  const [reportsTo, setReportsTo] = useState(initial?.reportsToCode ?? "")
  const [jobFamily, setJobFamily] = useState(initial?.jobFamily ?? "")
  const [jobGrade, setJobGrade] = useState(initial?.jobGrade ?? "")
  const [remark, setRemark] = useState(initial?.remark ?? "")
  const [description, setDescription] = useState(initial?.description ?? "")
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    const node = dialogRef.current
    if (node !== null && !node.open) {
      node.showModal()
    }
  }, [])

  const codeError = mode === "create" && code.trim() === ""
    ? "编码必填（业务主键，创建后不可改）"
    : null
  const nameError = name.trim() === ""
    ? "名称必填"
    : null

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setTouched(true)
    if (codeError !== null || nameError !== null) {
      return
    }
    const draft: PositionDraft = {
      code: code.trim(),
      name: name.trim(),
      kind,
      enabled,
      headcount: Number.parseInt(headcount, 10) || 0,
      sortOrder: Number.parseInt(sortOrder, 10) || 0,
      level: Number.parseInt(level, 10) || 0,
      isKeyPosition: isKey,
      orgUnitCode: orgUnit,
      reportsToCode: reportsTo,
      jobFamily: jobFamily.trim(),
      jobGrade: jobGrade.trim(),
      remark: remark.trim(),
      description: description.trim()
    }
    if (mode === "create") {
      create.mutate(draft, {
        onSuccess: () => onClose()
      })
    } else {
      update.mutate({ code: initial?.code ?? draft.code, draft }, {
        onSuccess: () => onClose()
      })
    }
  }

  const reportOptions = (positions.data?.items ?? []).filter(p => p.code !== initial?.code)

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${formId}-title`}
      className="w-full max-w-xl border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <form onSubmit={submit} className="flex max-h-[85vh] flex-col gap-4 overflow-auto p-6">
        <h2 id={`${formId}-title`} className="font-display text-base font-semibold">
          {mode === "create"
            ? "新建职位"
            : "编辑职位"}
        </h2>

        <TextField
          label="编码（业务主键）"
          value={code}
          onChange={setCode}
          autoFocus={mode === "create"}
          error={touched
            ? codeError
            : null}
          trailing={mode === "edit"
            ? <span className="text-xs text-ink-3">不可改</span>
            : undefined}
        />
        <TextField
          label="名称"
          value={name}
          onChange={setName}
          error={touched
            ? nameError
            : null}
        />

        <div className="flex gap-4">
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-sm text-ink-2">类型</span>
            <select
              value={kind}
              onChange={event => setKind(event.target.value as PositionKind)}
              className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
            >
              {KIND_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1.5">
            <span className="text-sm text-ink-2">状态</span>
            <select
              value={enabled
                ? "on"
                : "off"}
              onChange={event => setEnabled(event.target.value === "on")}
              className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
            >
              <option value="on">启用</option>
              <option value="off">停用</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-ink-2">所属组织单元</span>
          <select
            value={orgUnit}
            onChange={event => setOrgUnit(event.target.value)}
            className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
          >
            <option value="">未分配</option>
            {(orgs.data ?? []).map(option => (
              <option key={option.code} value={option.code}>
                {`${"　".repeat(option.depth)}${option.name}（${option.code}）`}
              </option>
            ))}
          </select>
          <span className="text-xs text-ink-3">
            组织候选是所有单元的摊平列表（契约没有「全量组织」接口，这里逐层取 children）。
          </span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-ink-2">汇报上级职位</span>
          <select
            value={reportsTo}
            onChange={event => setReportsTo(event.target.value)}
            className="h-9 border border-line-strong bg-ground px-2.5 text-sm text-ink outline-none focus:border-amber"
          >
            <option value="">
              {mode === "create"
                ? "无上级"
                : "不修改"}
            </option>
            {reportOptions.map(option => (
              <option key={option.code} value={option.code}>
                {`${option.name === ""
                  ? option.code
                  : option.name}（${option.code}）`}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span>编制人数</span>
            <input
              type="number"
              min={0}
              value={headcount}
              onChange={event => setHeadcount(event.target.value)}
              className="num h-8 w-20 border border-line-strong bg-ground px-2 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span>排序号</span>
            <input
              type="number"
              min={0}
              value={sortOrder}
              onChange={event => setSortOrder(event.target.value)}
              className="num h-8 w-20 border border-line-strong bg-ground px-2 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <span>层级</span>
            <input
              type="number"
              min={0}
              value={level}
              onChange={event => setLevel(event.target.value)}
              className="num h-8 w-20 border border-line-strong bg-ground px-2 text-sm text-ink outline-none focus:border-amber"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={isKey}
              onChange={event => setIsKey(event.target.checked)}
              className="size-4 accent-amber"
            />
            关键岗位
          </label>
        </div>
        {mode === "edit" && (
          <p className="-mt-2 text-xs text-ink-3">
            这三个数值与「关键岗位」勾选在提交时都带 `*_set` 位——只有带位才能把值改成
            0 / 取消勾选（契约如此，后端按 set 位判断）。
          </p>
        )}

        <div className="flex gap-4">
          <TextField
            label="职务序列（如 技术 / 销售）"
            value={jobFamily}
            onChange={setJobFamily}
          />
          <TextField
            label="职级（如 P5 / M2）"
            value={jobGrade}
            onChange={setJobGrade}
          />
        </div>

        <TextField
          label="备注"
          value={remark}
          onChange={setRemark}
        />
        <TextField
          label="描述"
          value={description}
          onChange={setDescription}
        />

        {failure !== null && (
          <p role="alert" className="text-sm text-alert">{writeErrorMessage(failure)}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={pending}>取消</Button>
          <Button type="submit" disabled={pending}>
            {pending
              ? "提交中…"
              : mode === "create"
                ? "创建"
                : "保存"}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

interface DeleteDialogProps {
  readonly node: PositionRecord
  readonly reportsCount: number
  readonly onClose: () => void
}

/**
 * 删除确认。**必须在点下去之前说清悬挂引用**：契约对删除没有约束，删掉一个职位后
 * 原本汇报给它的职位会指向一个不存在的 code（后端不会拦，页面也不该假装安全）。
 */
export function DeleteDialog({ node, reportsCount, onClose }: DeleteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const remove = useDeletePosition()
  const titleId = useId()

  useEffect(() => {
    const dialogNode = dialogRef.current
    if (dialogNode !== null && !dialogNode.open) {
      dialogNode.showModal()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={titleId}
      className="w-full max-w-md border border-line-strong bg-surface p-0 text-ink backdrop:bg-ground/80"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="font-display text-base font-semibold">删除职位</h2>
        <p className="text-sm text-ink-2">
          确认删除
          {" "}
          <span className="text-ink">
            {node.name === ""
              ? node.code
              : node.name}
          </span>
          ？
        </p>
        {reportsCount > 0
          ? (
              <p className="border border-line-strong px-3 py-2 text-xs text-ink-3">
                当前有
                {" "}
                <span className="num text-ink">{reportsCount}</span>
                {" "}
                个职位汇报给它。接口**不做引用检查**，删除后这些职位的「汇报上级」会指向一个
                已不存在的 code（悬挂引用）。建议先把它们的上级改掉。
              </p>
            )
          : (
              <p className="text-xs text-ink-3">
                没有职位汇报给它；删除不会留下悬挂引用。
              </p>
            )}
        {remove.error !== null && (
          <p role="alert" className="text-sm text-alert">{writeErrorMessage(remove.error)}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={remove.isPending}>取消</Button>
          <Button
            type="button"
            onClick={() => remove.mutate(node.code, { onSuccess: onClose })}
            disabled={remove.isPending}
          >
            {remove.isPending
              ? "删除中…"
              : "确认删除"}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
