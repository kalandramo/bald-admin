import type {
  AuditListWire,
  AuditRecordWire,
  DistributionWire,
  LoginTrendWire,
  OverviewWire,
  TokenPairWire,
  WhoAmIWire
} from "./contract"
import type {
  AuditEvent,
  AuditPage,
  AuditResult,
  CurrentUser,
  DictEntryList,
  DictEntryRecord,
  DictTypeList,
  DictTypeRecord,
  DistributionItem,
  InboxItem,
  InboxState,
  LanguageList,
  LanguageRecord,
  MenuKind,
  MenuNode,
  MenuTree,
  OrgUnitKind,
  OrgUnitNode,
  OrgUnitPage,
  Overview,
  PositionKind,
  PositionList,
  PositionRecord,
  SecretRecord,
  TaskActionOutcome,
  TaskList,
  TaskRecord,
  TenantList,
  TenantRecord,
  TenantState,
  TokenPair,
  TrendPoint,
  UserPage,
  UserRecord
} from "./domain"
import type { DictEntry, DictType, GetSecretResponse, Language, ListUsersResponse, Menu, OrgUnit, Position, Recipient, Task, Tenant, User } from "@/api/generated/model"
import { CreateOrgUnitRequestType, CreatePositionRequestStatus, CreatePositionRequestType, TenantStatus } from "@/api/generated/model"
import { DictEntryServiceListDictEntriesResponse } from "@/api/generated/zod/dict-entry-service.zod"
import { DictTypeServiceListDictTypesResponse } from "@/api/generated/zod/dict-type-service.zod"
import { InboxServiceListUserInboxResponse } from "@/api/generated/zod/inbox-service.zod"
import { LanguageServiceListLanguagesResponse } from "@/api/generated/zod/language-service.zod"
import { MenuServiceGetMenuResponse, MenuServiceListMenusResponse } from "@/api/generated/zod/menu-service.zod"
import { OrgUnitServiceListOrgUnitsResponse } from "@/api/generated/zod/org-unit-service.zod"
import { PositionServiceListPositionsResponse } from "@/api/generated/zod/position-service.zod"
import { SecretServiceGetSecretResponse } from "@/api/generated/zod/secret-service.zod"
import {
  TaskServiceCountTasksResponse,
  TaskServiceListTasksResponse,
  TaskServiceRestartAllTasksResponse,
  TaskServiceStartAllTasksResponse,
  TaskServiceStopAllTasksResponse
} from "@/api/generated/zod/task-service.zod"
import { TenantServiceListTenantsResponse } from "@/api/generated/zod/tenant-service.zod"

/** protojson 的 Timestamp 是 RFC 3339 字符串，转成 epoch 毫秒；不可解析记为 null */
function parseTimestamp(value: string | undefined): number | null {
  if (value === undefined) {
    return null
  }
  const ms = Date.parse(value)
  return Number.isNaN(ms)
    ? null
    : ms
}

export function toTokenPair(wire: TokenPairWire): TokenPair {
  return {
    accessToken: wire.access_token,
    expiresAt: parseTimestamp(wire.expires_at)
  }
}

export function toCurrentUser(wire: WhoAmIWire): CurrentUser {
  return {
    username: wire.username,
    userId: wire.user_id,
    tenantId: wire.tenant_id,
    roles: wire.roles
  }
}

export function toOverview(wire: OverviewWire): Overview {
  return {
    userCount: wire.user_count,
    roleCount: wire.role_count,
    todayLogins: wire.today_login_count,
    todayOperations: wire.today_operation_count
  }
}

export function toTrend(wire: LoginTrendWire): TrendPoint[] {
  return wire.points.map(point => ({ date: point.date, count: point.count }))
}

export function toDistribution(wire: DistributionWire): DistributionItem[] {
  return wire.items.map(item => ({ label: item.label, count: item.count }))
}

const KNOWN_CATEGORIES = [
  "login",
  "operation",
  "api",
  "data_access",
  "permission"
] as const
type KnownCategory = (typeof KNOWN_CATEGORIES)[number]

const KNOWN_CATEGORY_SET: ReadonlySet<string> = new Set<string>(KNOWN_CATEGORIES)

function isKnownCategory(value: string): value is KnownCategory {
  return KNOWN_CATEGORY_SET.has(value)
}

function toResult(value: string): AuditResult {
  switch (value) {
    case "allow":
    case "deny":
    case "error":
      return value
    default:
      return "unknown"
  }
}

export function toAuditEvent(wire: AuditRecordWire): AuditEvent {
  const base = {
    id: wire.id,
    time: parseTimestamp(wire.time),
    tenantId: wire.tenant_id,
    subject: wire.subject,
    object: wire.object,
    action: wire.action,
    result: toResult(wire.result),
    error: wire.error,
    ip: wire.ip_address,
    userAgent: wire.user_agent,
    requestId: wire.request_id,
    traceId: wire.trace_id
  }

  if (!isKnownCategory(wire.category)) {
    return { ...base, category: "unknown" }
  }

  switch (wire.category) {
    case "api":
      return {
        ...base,
        category: "api",
        http: wire.http_method === ""
          ? null
          : {
              method: wire.http_method,
              path: wire.path,
              statusCode: wire.status_code,
              latencyMs: wire.latency_ms
            }
      }
    case "login":
      return {
        ...base,
        category: "login",
        sessionId: wire.session_id,
        mfaStatus: wire.mfa_status
      }
    case "data_access":
      return {
        ...base,
        category: "data_access",
        tableName: wire.table_name,
        dataSource: wire.data_source,
        dbUser: wire.db_user,
        sqlText: wire.sql_text,
        affectedRows: wire.affected_rows
      }
    case "permission":
      return {
        ...base,
        category: "permission",
        targetType: wire.target_type,
        targetId: wire.target_id,
        oldValue: wire.old_value,
        newValue: wire.new_value
      }
    case "operation":
      return { ...base, category: "operation" }
    default: {
      // 新增 category 时编译器会在这里报错，提醒补映射
      const unhandled: never = wire.category
      return unhandled
    }
  }
}

/** meta.total 是 uint64 的字符串形态；空串（无更多）或缺失都视为没有下一页 */
export function toAuditPage(wire: AuditListWire): AuditPage {
  const total = wire.meta?.total
  const parsedTotal = total === undefined
    ? Number.NaN
    : Number(total)
  return {
    events: wire.items.map(toAuditEvent),
    nextToken: wire.meta?.next_token === undefined || wire.meta.next_token === ""
      ? null
      : wire.meta.next_token,
    total: Number.isFinite(parsedTotal)
      ? parsedTotal
      : null
  }
}

/** 生成的契约类型 → 用户条目。字段名与零值缺省止步于此 */
export function toUserRecord(wire: User): UserRecord {
  return {
    id: wire.id ?? "",
    username: wire.username ?? "",
    roles: wire.roles ?? [],
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

export function toUserPage(wire: ListUsersResponse): UserPage {
  const users = (wire.users ?? []).map(toUserRecord)
  return {
    users,
    total: wire.total ?? users.length
  }
}

/**
 * 单个菜单节点的运行时 schema：取自已生成的 GetMenuResponse（其 menu 字段就是
 * Menu 形状），而不是手写字段表——字段仍由契约决定，没有第二份 DTO。
 *
 * 递归在契约生成这一环是断的：orval 对自引用类型只能生成
 * `children: zod.array(zod.unknown())`（它撑不住递归 schema）。所以下面用同一个
 * 节点 schema 对 children 逐层重跑——否则只有第一层受 FR-8 的运行时校验保护，
 * 深层节点可以带着任何形状混进领域层。
 */
const menuNodeSchema = MenuServiceGetMenuResponse.shape.menu.unwrap()

type MenuWire = Omit<Menu, "children"> & {
  children?: readonly MenuWire[]
}

function parseMenuNode(raw: unknown): MenuWire {
  const { children, ...rest } = menuNodeSchema.parse(raw)
  if (!Array.isArray(children) || children.length === 0) {
    return rest
  }
  return {
    ...rest,
    children: children.map(child => parseMenuNode(child))
  }
}

function menuKind(value: string | undefined): MenuKind {
  switch (value) {
    case "TYPE_CATALOG":
      return "catalog"
    case "TYPE_MENU":
      return "menu"
    case "TYPE_BUTTON":
      return "button"
    default:
      return "unknown"
  }
}

function toMenuNodeWire(wire: MenuWire): MenuNode {
  return {
    id: wire.id ?? "",
    parentId: wire.parent_id ?? "",
    kind: menuKind(wire.type),
    name: wire.name ?? "",
    path: wire.path ?? "",
    component: wire.component ?? "",
    title: wire.title ?? "",
    icon: wire.icon ?? "",
    order: wire.order ?? 0,
    // STATUS_OFF 才是停用；UNSPECIFIED 是后端 Create 恒写 ON 的老行，按启用算
    enabled: wire.status !== "STATUS_OFF",
    remark: wire.remark ?? "",
    children: (wire.children ?? []).map(toMenuNodeWire)
  }
}

/** 单个菜单节点（创建/更新响应）→ 领域节点，同样逐层校验 */
export function toMenuNode(raw: unknown): MenuNode {
  return toMenuNodeWire(parseMenuNode(raw))
}

/** 生成的菜单树 → 领域树（逐层运行时校验，见 parseMenuNode 的说明） */
export function toMenuTree(raw: unknown): MenuTree {
  const wire = MenuServiceListMenusResponse.parse(raw)
  const nodes = (wire.items ?? []).map(item => toMenuNodeWire(parseMenuNode(item)))
  return {
    nodes,
    // total 缺省时按实际节点数兜底，而不是显示 0——树里有节点却报 0 是误导
    total: wire.total ?? countMenuNodes(nodes)
  }
}

export function countMenuNodes(nodes: readonly MenuNode[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countMenuNodes(node.children), 0)
}

/** 语言条目：契约 → 领域（时间戳转 epoch 毫秒，缺省为 null） */
export function toLanguageRecord(wire: Language): LanguageRecord {
  return {
    id: wire.id ?? "",
    languageName: wire.language_name ?? "",
    nativeName: wire.native_name ?? "",
    isDefault: wire.is_default ?? false,
    enabled: wire.is_enabled ?? false,
    sortOrder: wire.sort_order ?? 0,
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/** 语言列表：先过生成的 zod（FR-8），再逐条映射 */
export function toLanguageList(raw: unknown): LanguageList {
  const wire = LanguageServiceListLanguagesResponse.parse(raw)
  const items = (wire.items ?? []).map(toLanguageRecord)
  return {
    items,
    total: wire.total ?? items.length
  }
}

/** 字典类型：契约 → 领域 */
export function toDictType(wire: DictType): DictTypeRecord {
  return {
    id: wire.id ?? "",
    typeName: wire.type_name ?? "",
    enabled: wire.enabled ?? false,
    sortOrder: wire.sort_order ?? 0,
    remark: wire.remark ?? "",
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/** 字典类型列表：先过生成的 zod（FR-8），再逐条映射 */
export function toDictTypeList(raw: unknown): DictTypeList {
  const wire = DictTypeServiceListDictTypesResponse.parse(raw)
  const items = (wire.items ?? []).map(toDictType)
  return { items, total: wire.total ?? items.length }
}

/**
 * 字典项：契约 → 领域。
 *
 * numeric 保持「未设置 ≠ 0」的区分：这列在更新请求里有 numeric_set 位，未设置
 * 与显式 0 在后端是两种不同语义（不改 / 清空 vs 值就是 0）。领域层用 null 表达
 * 未设置、0 表达真值 0，页面据此决定显示「—」还是「0」。
 */
export function toDictEntry(wire: DictEntry): DictEntryRecord {
  return {
    id: wire.id ?? "",
    typeCode: wire.type_code ?? "",
    value: wire.value ?? "",
    label: wire.label ?? "",
    numeric: wire.numeric ?? null,
    sortOrder: wire.sort_order ?? 0,
    enabled: wire.enabled ?? false,
    remark: wire.remark ?? "",
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/** 字典项列表（某类型下，或全量）：先过生成的 zod，再逐条映射 */
export function toDictEntryList(raw: unknown): DictEntryList {
  const wire = DictEntryServiceListDictEntriesResponse.parse(raw)
  const items = (wire.items ?? []).map(toDictEntry)
  return { items, total: wire.total ?? items.length }
}

/**
 * 任务：契约 → 领域。
 *
 * `running` 原样透传（后端是进程内状态，缺省即 false），不做任何推断——
 * 把「没在跑」当成「已停用」是这类页最容易犯的错，enable 与 running 是两件事。
 */
export function toTaskRecord(wire: Task): TaskRecord {
  return {
    id: wire.id ?? "",
    typeName: wire.type_name ?? "",
    kind: wire.type ?? "",
    cronSpec: wire.cron_spec ?? "",
    taskPayload: wire.task_payload ?? "",
    enabled: wire.enable ?? false,
    taskOptions: wire.task_options ?? "",
    remark: wire.remark ?? "",
    running: wire.running ?? false,
    createdAt: parseTimestamp(wire.created_at)
  }
}

/** 任务列表。契约里 ListTasksResponse 没有 total，用条数补齐（与 count 接口对账是另一件事） */
export function toTaskList(raw: unknown): TaskList {
  const wire = TaskServiceListTasksResponse.parse(raw)
  const items = (wire.items ?? []).map(toTaskRecord)
  return { items, total: items.length }
}

/** CountTasks：独立接口，单独校验 */
export function toTaskCount(raw: unknown): number {
  return TaskServiceCountTasksResponse.parse(raw).total ?? 0
}

/** 批量动作结果：start/restart 有计数，stop 只有 message——不把缺失的计数据编成 0 */
export function toTaskActionOutcome(raw: unknown, action: "start" | "stop" | "restart"): TaskActionOutcome {
  switch (action) {
    case "start": {
      const wire = TaskServiceStartAllTasksResponse.parse(raw)
      return { message: "已启动", count: wire.started ?? 0 }
    }
    case "restart": {
      const wire = TaskServiceRestartAllTasksResponse.parse(raw)
      return { message: "已重启", count: wire.restarted ?? 0 }
    }
    default: {
      // 后端 stop-all 只回一句 message，**不含计数**（start/restart 才有）。
      // 所以文案不能写成「已停止 N 个」——那个 N 是编出来的。实测：无调度器时
      // 它同样 200 + "stopped"（停止是幂等 no-op），更不能拿它当「确实停了」的证据。
      const wire = TaskServiceStopAllTasksResponse.parse(raw)
      const receipt = wire.message ?? "stopped"
      return { message: `已发送停止请求（后端回执 ${receipt}，不返回计数）`, count: null }
    }
  }
}

/* ── 组织单元（懒加载树：根节点分页 + children 独立分页） ───────────────── */

/** 生成物里 OrgUnit 的 type 是 `TYPE_*` 枚举名；领域侧归一成小写词。 */
const ORG_UNIT_KINDS: readonly OrgUnitKind[] = [
  "company",
  "division",
  "department",
  "team",
  "project",
  "committee",
  "region",
  "subsidiary",
  "branch",
  "other"
]

/**
 * 把契约里的 `TYPE_DIVISION` 归一成 `division`。
 *
 * 同时接受裸名（`DIVISION`）：本域契约给的是带前缀形态，但菜单域是裸名——收窄到
 * 一种写法会让「将来后端统一枚举形状」变成前端事故（那时读到的值会突然不认得）。
 * 未知值落 `unknown`，不猜。
 */
export function toOrgUnitKind(value: string | undefined): OrgUnitKind {
  if (value === undefined || value === "") {
    return "unknown"
  }
  const bare = value.startsWith("TYPE_")
    ? value.slice("TYPE_".length)
    : value
  const lower = bare.toLowerCase()
  return (ORG_UNIT_KINDS as readonly string[]).includes(lower)
    ? lower as OrgUnitKind
    : "unknown"
}

/**
 * 领域 → 契约：提交时必须带 `TYPE_` 前缀（裸名会被 protojson 解析成 UNSPECIFIED）。
 *
 * 表值全部取自**生成物**的枚举常量，不手写 `"TYPE_COMPANY"` 之类的字面量——
 * 否则契约改了（比如新增一种组织类型或改名）这里不会红，页面会静默发错值（D2）。
 */
const KIND_TO_WIRE: Readonly<Record<OrgUnitKind, CreateOrgUnitRequestType>> = {
  company: CreateOrgUnitRequestType.TYPE_COMPANY,
  division: CreateOrgUnitRequestType.TYPE_DIVISION,
  department: CreateOrgUnitRequestType.TYPE_DEPARTMENT,
  team: CreateOrgUnitRequestType.TYPE_TEAM,
  project: CreateOrgUnitRequestType.TYPE_PROJECT,
  committee: CreateOrgUnitRequestType.TYPE_COMMITTEE,
  region: CreateOrgUnitRequestType.TYPE_REGION,
  subsidiary: CreateOrgUnitRequestType.TYPE_SUBSIDIARY,
  branch: CreateOrgUnitRequestType.TYPE_BRANCH,
  other: CreateOrgUnitRequestType.TYPE_OTHER,
  unknown: CreateOrgUnitRequestType.TYPE_UNSPECIFIED
}

export function toOrgUnitTypeWire(kind: OrgUnitKind): CreateOrgUnitRequestType {
  return KIND_TO_WIRE[kind]
}

/** `STATUS_ON` / `ON` → enabled；未知与 UNSPECIFIED 都按停用处理（不假装启用）。 */
function toOrgUnitEnabled(value: string | undefined): boolean {
  if (value === undefined || value === "") {
    return false
  }
  const bare = value.startsWith("STATUS_")
    ? value.slice("STATUS_".length)
    : value
  return bare === "ON"
}

/** ListOrgUnitsResponse 里 OrgUnit schema 的宽松版本（children 递归校验用）。 */
// items 在契约里是 optional（proto repeated 可为空）→ 先剥 optional 再取数组元素 schema。
const orgUnitNodeSchema = OrgUnitServiceListOrgUnitsResponse.shape.items.unwrap().element

type OrgUnitWire = Omit<OrgUnit, "children"> & {
  children?: readonly OrgUnitWire[]
}

/**
 * 逐层校验：与菜单页同一处限制——orval 对自引用类型只能生成
 * `children: zod.array(zod.unknown())`。本域当前 children 恒为空（根列表不预填、
 * children 接口返回扁平列表），但契约形状允许它有值，所以照样递归校验，
 * 免得将来后端补上 children 时深层数据绕过 FR-8。
 */
function parseOrgUnitNode(raw: unknown): OrgUnitWire {
  const { children, ...rest } = orgUnitNodeSchema.parse(raw)
  if (!Array.isArray(children) || children.length === 0) {
    return rest
  }
  return {
    ...rest,
    children: children.map(child => parseOrgUnitNode(child))
  }
}

export function toOrgUnitNode(raw: unknown): OrgUnitNode {
  return toOrgUnitNodeWire(parseOrgUnitNode(raw))
}

function toOrgUnitNodeWire(wire: OrgUnitWire): OrgUnitNode {
  return {
    id: wire.id ?? "",
    code: wire.code ?? "",
    name: wire.name ?? "",
    kind: toOrgUnitKind(wire.type),
    parentCode: wire.parent_id ?? "",
    path: wire.path ?? "",
    enabled: toOrgUnitEnabled(wire.status),
    sortOrder: wire.sort_order ?? 0,
    leaderId: wire.leader_id ?? "",
    leaderName: wire.leader_name ?? "",
    remark: wire.remark ?? "",
    description: wire.description ?? "",
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/** `meta.total` 在契约里是 string（proto int64）；parse 失败按 0，不猜。 */
function parseMetaTotal(value: string | undefined): number {
  if (value === undefined || value === "") {
    return 0
  }
  const n = Number.parseInt(value, 10)
  return Number.isNaN(n)
    ? 0
    : n
}

/**
 * 一页组织单元。`items` 逐条过 zod（每条都是完整节点 schema），`meta` 取分页字段。
 * 根列表与 children 列表共用（两者响应形状相同，只有 meta 语义不同：前者 total 是
 * 根节点总数，后者是该父节点下的直接子节点数）。
 */
export function toOrgUnitPage(raw: unknown): OrgUnitPage {
  const wire = OrgUnitServiceListOrgUnitsResponse.parse(raw)
  const meta = wire.meta
  return {
    items: (wire.items ?? []).map(item => toOrgUnitNode(item)),
    total: parseMetaTotal(meta?.total),
    totalPages: meta?.total_pages ?? 0,
    currentPage: meta?.current_page ?? 1,
    pageSize: meta?.page_size ?? 0
  }
}

/* ── 职位（平表 + 两个引用，两者都回填名称） ─────────────────────────── */

const POSITION_KINDS: readonly PositionKind[] = [
  "regular",
  "leader",
  "manager",
  "intern",
  "contract",
  "other"
]

/** `TYPE_MANAGER` / `MANAGER` → `manager`；未知落 unknown（与 OrgUnitKind 同口径）。 */
export function toPositionKind(value: string | undefined): PositionKind {
  if (value === undefined || value === "") {
    return "unknown"
  }
  const bare = value.startsWith("TYPE_")
    ? value.slice("TYPE_".length)
    : value
  const lower = bare.toLowerCase()
  return (POSITION_KINDS as readonly string[]).includes(lower)
    ? lower as PositionKind
    : "unknown"
}

/** 领域 → 契约：值取自生成常量，不写字面量（D2）。 */
const POSITION_KIND_TO_WIRE: Readonly<Record<PositionKind, CreatePositionRequestType>> = {
  regular: CreatePositionRequestType.TYPE_REGULAR,
  leader: CreatePositionRequestType.TYPE_LEADER,
  manager: CreatePositionRequestType.TYPE_MANAGER,
  intern: CreatePositionRequestType.TYPE_INTERN,
  contract: CreatePositionRequestType.TYPE_CONTRACT,
  other: CreatePositionRequestType.TYPE_OTHER,
  unknown: CreatePositionRequestType.TYPE_UNSPECIFIED
}

export function toPositionTypeWire(kind: PositionKind): CreatePositionRequestType {
  return POSITION_KIND_TO_WIRE[kind]
}

/** 启用状态 → 契约枚举（值取自生成常量）。 */
export function toPositionStatusWire(enabled: boolean): CreatePositionRequestStatus {
  return enabled
    ? CreatePositionRequestStatus.STATUS_ON
    : CreatePositionRequestStatus.STATUS_OFF
}

/** `STATUS_ON` / `ON` → enabled；未知按停用（不假装启用）。 */
const positionEnabled = toOrgUnitEnabled

const positionNodeSchema = PositionServiceListPositionsResponse.shape.items.unwrap().element

export function toPositionRecord(raw: unknown): PositionRecord {
  const wire = positionNodeSchema.parse(raw) as Position
  return {
    id: wire.id ?? "",
    code: wire.code ?? "",
    name: wire.name ?? "",
    kind: toPositionKind(wire.type),
    enabled: positionEnabled(wire.status),
    headcount: wire.headcount ?? 0,
    sortOrder: wire.sort_order ?? 0,
    level: wire.level ?? 0,
    isKeyPosition: wire.is_key_position ?? false,
    orgUnitCode: wire.org_unit_id ?? "",
    orgUnitName: wire.org_unit_name ?? "",
    reportsToCode: wire.reports_to_position_id ?? "",
    reportsToName: wire.reports_to_position_name ?? "",
    jobFamily: wire.job_family ?? "",
    jobGrade: wire.job_grade ?? "",
    remark: wire.remark ?? "",
    description: wire.description ?? "",
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/**
 * 职位列表。契约里 `ListPositionsResponse` 有一个 `total`，**但我按 items 计数**：
 * 该字段是后端 `uint32(len(out))` 的现算值（见 gin 的 ListPositions），与 items 恒等；
 * 用它反而多一处「total 与 items 不一致时该信谁」的歧义。
 */
export function toPositionList(raw: unknown): PositionList {
  const wire = PositionServiceListPositionsResponse.parse(raw)
  const items = (wire.items ?? []).map(item => toPositionRecord(item))
  return { items, total: items.length }
}

/* ── 租户（平台级：跨租户全量、不分页） ─────────────────────────────── */

const TENANT_STATE_TO_WIRE: Readonly<Record<Exclude<TenantState, "unknown">, TenantStatus>> = {
  on: TenantStatus.STATUS_ON,
  off: TenantStatus.STATUS_OFF,
  freeze: TenantStatus.STATUS_FREEZE
}

/**
 * 读：`STATUS_ON` → `on`。**未知落 unknown 而不是 on/off**——把读不懂的状态猜成
 * 「启用」会让页面显示一个假的乐观结论。
 */
export function toTenantState(value: string | undefined): TenantState {
  if (value === undefined || value === "") {
    return "unknown"
  }
  switch (value) {
    case TenantStatus.STATUS_ON:
      return "on"
    case TenantStatus.STATUS_OFF:
      return "off"
    case TenantStatus.STATUS_FREEZE:
      return "freeze"
    default:
      return "unknown"
  }
}

/** 写：只能发 ON / OFF / FREEZE 三种（UNSPECIFIED 表示「不改」，更新时不该出现）。 */
export function toTenantStatusWire(state: Exclude<TenantState, "unknown">): TenantStatus {
  return TENANT_STATE_TO_WIRE[state]
}

/** 平台租户受保护：后端拒删（400 `tenant/platform_protected`），页面提前禁用入口。 */
export const PROTECTED_TENANT_ID = "platform"

const tenantNodeSchema = TenantServiceListTenantsResponse.shape.items.unwrap().element

export function toTenantRecord(raw: unknown): TenantRecord {
  const wire = tenantNodeSchema.parse(raw) as Tenant
  const id = wire.id ?? ""
  return {
    id,
    name: wire.name ?? "",
    state: toTenantState(wire.status),
    remark: wire.remark ?? "",
    protected: id === PROTECTED_TENANT_ID,
    createdAt: parseTimestamp(wire.created_at),
    updatedAt: parseTimestamp(wire.updated_at)
  }
}

/**
 * 租户列表。契约的 `total` 是 **uint32 → 数字**（不是组织单元那种 string），
 * 但后端就是 `uint32(len(items))` 的现算值，所以仍以 items 为准：两边不一致时
 * 没有「该信谁」的歧义。
 */
export function toTenantList(raw: unknown): TenantList {
  const wire = TenantServiceListTenantsResponse.parse(raw)
  const items = (wire.items ?? []).map(item => toTenantRecord(item))
  return { items, total: items.length }
}

/* ── 机密（受限资源：按 ID 取，无列表） ───────────────────────────────── */

/**
 * 机密响应 → 领域。getSecretResponse 在 zod 里是**直接对象**（不是 {secret: ...}
 * 包裹），因为它沿用的是加性演化后的平铺形状（id/content/viewer/name/tenant_id）。
 */
export function toSecretRecord(raw: unknown): SecretRecord {
  const wire = SecretServiceGetSecretResponse.parse(raw) as GetSecretResponse
  return {
    id: wire.id ?? "",
    name: wire.name ?? "",
    content: wire.content ?? "",
    tenantId: wire.tenant_id ?? "",
    viewer: wire.viewer ?? ""
  }
}

/**
 * 遮罩后的展示串：只露首尾各 2 个字符，中间用固定个数的星号（不按真实长度铺，
 * 免得把密钥长度也泄露出去）。长度 <= 8 时整串遮掉。
 */
export function maskSecret(content: string): string {
  if (content === "") {
    return ""
  }
  if (content.length <= 8) {
    return "••••••••"
  }
  return `${content.slice(0, 2)}••••${content.slice(-2)}`
}

/* ── 收件箱 ───────────────────────────────────────────────────────────── */

/** 契约的自由字符串 → 领域状态。未知值单独成档，不猜成已读/未读。 */
export function toInboxState(value: string | undefined): InboxState {
  switch (value) {
    case "UNREAD":
      return "unread"
    case "READ":
      return "read"
    case "DELETED":
      return "deleted"
    case "REVOKED":
      return "revoked"
    default:
      return "unknown"
  }
}

export function toInboxItem(wire: Recipient): InboxItem {
  return {
    id: wire.id ?? "",
    messageId: wire.message_id ?? "",
    senderUserId: wire.sender_user_id ?? "",
    title: wire.title ?? "",
    content: wire.content ?? "",
    state: toInboxState(wire.status),
    readAt: parseTimestamp(wire.read_at),
    createdAt: parseTimestamp(wire.created_at)
  }
}

/**
 * 收件箱列表 → 领域，**按时间倒序**（新的在前）。
 *
 * 契约不保证顺序（后端直接 `store.List`，没有 ORDER BY），所以排序在前端定死，
 * 并作为判据钉住——否则同一份数据在不同时刻渲染出不同顺序，用户会以为有新消息。
 */
export function toInboxList(raw: unknown): readonly InboxItem[] {
  const wire = InboxServiceListUserInboxResponse.parse(raw) as { items?: Recipient[] }
  return (wire.items ?? [])
    .map(toInboxItem)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
}
