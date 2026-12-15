/**
 * 前端领域模型。与线上契约（contract.ts）分离：页面只认这里的类型，
 * 线上字段名、零值缺省这些传输层细节止步于映射函数。
 */
import type { TaskType } from "@/api/generated/model"

export interface Overview {
  readonly userCount: number
  readonly roleCount: number
  readonly todayLogins: number
  readonly todayOperations: number
}

export interface TrendPoint {
  /** 自然日，格式 2006-01-02 */
  readonly date: string
  readonly count: number
}

export interface DistributionItem {
  readonly label: string
  readonly count: number
}

export interface TokenPair {
  readonly accessToken: string
  /** 到期时间（epoch 毫秒），后端未给或不可解析时为 null */
  readonly expiresAt: number | null
}

export interface CurrentUser {
  readonly username: string
  readonly userId: string
  readonly tenantId: string
  readonly roles: readonly string[]
}

export type AuditResult = "allow" | "deny" | "error" | "unknown"

interface AuditEventBase {
  readonly id: string
  /** 事件时间（epoch 毫秒），缺失或不可解析时为 null */
  readonly time: number | null
  readonly tenantId: string
  readonly subject: string
  readonly object: string
  readonly action: string
  readonly result: AuditResult
  readonly error: string
  readonly ip: string
  readonly userAgent: string
  readonly requestId: string
  readonly traceId: string
}

export interface HttpInfo {
  readonly method: string
  readonly path: string
  readonly statusCode: number
  readonly latencyMs: number
}

/**
 * 审计记录按 category 判别（后端单表并集，五类字段差异大）。
 * 带 kind 的判别联合让「取不存在的字段」在编译期就被拒绝。
 */
export type AuditEvent
  = | (AuditEventBase & { readonly category: "operation" | "unknown" })
    | (AuditEventBase & { readonly category: "api", readonly http: HttpInfo | null })
    | (AuditEventBase & { readonly category: "login", readonly sessionId: string, readonly mfaStatus: string })
    | (AuditEventBase & {
      readonly category: "data_access"
      readonly tableName: string
      readonly dataSource: string
      readonly dbUser: string
      readonly sqlText: string
      readonly affectedRows: number
    })
    | (AuditEventBase & {
      readonly category: "permission"
      readonly targetType: string
      readonly targetId: string
      readonly oldValue: string
      readonly newValue: string
    })

export interface AuditPage {
  readonly events: readonly AuditEvent[]
  /** 下一页游标，没有更多时为 null */
  readonly nextToken: string | null
  /** 过滤条件下的总数，后端未给时为 null */
  readonly total: number | null
}

/** 用户条目（用户管理页）。wire 类型来自生成契约，见 mapping.ts 的 toUserRecord */
export interface UserRecord {
  readonly id: string
  readonly username: string
  readonly roles: readonly string[]
  /** 创建时间（epoch 毫秒），缺失或不可解析时为 null */
  readonly createdAt: number | null
  /** 最近更新时间（epoch 毫秒），缺失或不可解析时为 null */
  readonly updatedAt: number | null
}

export interface UserPage {
  readonly users: readonly UserRecord[]
  readonly total: number
}

/** 菜单节点类型：契约 TYPE_* 归一后的领域取值（UNSPECIFIED 记为 unknown，不假装是菜单） */
export type MenuKind = "catalog" | "menu" | "button" | "unknown"

/** 菜单节点。后端按自引用树返回，children 已按 Order 升序 */
export interface MenuNode {
  readonly id: string
  /** 根节点为空串（后端以 ParentID 空表示根） */
  readonly parentId: string
  readonly kind: MenuKind
  readonly name: string
  readonly path: string
  readonly component: string
  /** 显示名（侧边栏文案） */
  readonly title: string
  readonly icon: string
  /** 同级排序号，升序 */
  readonly order: number
  /** STATUS_OFF 为停用；UNSPECIFIED 视为启用（后端 Create 恒写 ON） */
  readonly enabled: boolean
  readonly remark: string
  readonly children: readonly MenuNode[]
}

export interface MenuTree {
  readonly nodes: readonly MenuNode[]
  /** 全部节点数（含子孙，非根数） */
  readonly total: number
}

/** 语言条目。id 即标准语言代码（如 zh-CN）——它是业务主键，不是 UUID */
export interface LanguageRecord {
  readonly id: string
  readonly languageName: string
  readonly nativeName: string
  /** 是否默认语言（后端允许多条为真，未做唯一约束；页面只如实展示） */
  readonly isDefault: boolean
  readonly enabled: boolean
  /** 列表排序号，升序 */
  readonly sortOrder: number
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

export interface LanguageList {
  readonly items: readonly LanguageRecord[]
  readonly total: number
}

/** 字典类型。id 即类型编码（如 gender），是业务主键，不是 UUID */
export interface DictTypeRecord {
  readonly id: string
  readonly typeName: string
  readonly enabled: boolean
  readonly sortOrder: number
  readonly remark: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

export interface DictTypeList {
  readonly items: readonly DictTypeRecord[]
  readonly total: number
}

/**
 * 字典项。id 是 `typeCode:value` 的复合业务键，创建后 type_code / value 均不可变
 * （改它们等于换一条业务记录，后端不提供这种更新）。
 */
export interface DictEntryRecord {
  readonly id: string
  readonly typeCode: string
  readonly value: string
  readonly label: string
  /** 数值型附加信息；null = 未设置（不是 0，0 是一个合法值） */
  readonly numeric: number | null
  readonly sortOrder: number
  readonly enabled: boolean
  readonly remark: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

export interface DictEntryList {
  readonly items: readonly DictEntryRecord[]
  readonly total: number
}

/**
 * 任务类型。**取自生成物**：契约里 `Task.type` 已是 proto enum（`task.v1.TaskType`），
 * 值名刻意保持裸名（`PERIODIC` 等）以保 wire 兼容，所以生成物直接给出了这个封闭集。
 *
 * 这里剔除 `TASK_TYPE_UNSPECIFIED`：它是「未指定」而非一种任务类型，把它放进页面的
 * 类型选择器等于把一个非法输入当选项卖。后端对它的处置是 400（文案列出三个可选值）。
 */
export type TaskKind = Exclude<TaskType, "TASK_TYPE_UNSPECIFIED">

/**
 * 任务定义 + 运行态。
 *
 * **`running` 是进程内状态**：后端 `Biz.running` 是内存 map（typeName → entryID），
 * 进程重启后全部归 false，且数据库里没有这一列。页面必须如实说明，不能让人以为
 * 「running=false」等于「被停用」——停用看 enable。
 */
export interface TaskRecord {
  readonly id: string
  readonly typeName: string
  readonly kind: string
  readonly cronSpec: string
  readonly taskPayload: string
  readonly enabled: boolean
  readonly taskOptions: string
  readonly remark: string
  readonly running: boolean
  readonly createdAt: number | null
}

export interface TaskList {
  readonly items: readonly TaskRecord[]
  readonly total: number
}

/** 批量运维动作的返回：started / restarted 是计数，stop 只回一句 message */
export interface TaskActionOutcome {
  readonly message: string
  /** start-all / restart-all 的成功计数；stop-all 为 null */
  readonly count: number | null
}

/**
 * 组织单元类型。**注意与菜单域的差别**：这里契约给的是带前缀的枚举名
 * （`TYPE_COMPANY`），而 `Menu.type` 是自由字符串、后端存裸名（`CATALOG`）。
 * 两个域对「枚举字符串」的约定不一致，是仓库内的既成事实——前端在各自的映射层
 * 归一，提交时按各自要求的形状回写（本域必须带 `TYPE_` 前缀，否则 protojson
 * 会把它解析成 UNSPECIFIED 并被省略，实测如此）。
 */
export type OrgUnitKind
  = | "company"
    | "division"
    | "department"
    | "team"
    | "project"
    | "committee"
    | "region"
    | "subsidiary"
    | "branch"
    | "other"
    | "unknown"

/**
 * 组织单元节点。
 *
 * `path` 是**组织层级路径**（`/acme/eng/platform`，只由 code 组成）。它此前把
 * 内部主键 `<tenant>:<code>` 拼了进去（`/t-default:acme/...`），2026-12-14 已修；
 * 老数据仍是旧形态，故页面只**展示**不解析它。
 */
export interface OrgUnitNode {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: OrgUnitKind
  /** 父节点 code；根节点为空串 */
  readonly parentCode: string
  readonly path: string
  readonly enabled: boolean
  readonly sortOrder: number
  readonly leaderId: string
  readonly leaderName: string
  readonly remark: string
  readonly description: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

/**
 * 组织单元的一页结果。
 *
 * 本域与菜单不同：`GET /v1/org-units` **只返回根节点**，子节点由
 * `GET /v1/org-units/{code}/children` 单独分页取（不递归），所以页面是懒加载树。
 * `total` 来自 `meta.total`，契约里它是 **string**（proto int64 的 JSON 形态）。
 */
export interface OrgUnitPage {
  readonly items: readonly OrgUnitNode[]
  readonly total: number
  readonly totalPages: number
  readonly currentPage: number
  readonly pageSize: number
}

/**
 * 职位类型。契约给的是 proto enum（`TYPE_REGULAR` 等），归一成小写词——与组织单元
 * 同一套读法（`OrgUnitKind` 的注释解释了「两个域枚举形状不一致」这件事）。
 */
export type PositionKind
  = | "regular"
    | "leader"
    | "manager"
    | "intern"
    | "contract"
    | "other"
    | "unknown"

/**
 * 职位。平表，但带**两个外键式引用**：所属组织单元与汇报上级职位，两条都由后端
 * 回填 `*_name`（`refs` 里的名字只用于展示，写回去时用 code）。
 *
 * `headcount` / `sortOrder` / `level` 的「改成 0」需要通过 `*_set` 位表达——契约
 * 声明了这些位，页面也必须传（见 PositionDraft 的说明）。
 */
export interface PositionRecord {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: PositionKind
  readonly enabled: boolean
  readonly headcount: number
  readonly sortOrder: number
  readonly level: number
  readonly isKeyPosition: boolean
  /** 所属组织单元 code（空 = 未分配） */
  readonly orgUnitCode: string
  /** 后端回填的组织名（code 对应的实体已删时可能为空） */
  readonly orgUnitName: string
  /** 汇报上级职位 code（空 = 无上级） */
  readonly reportsToCode: string
  readonly reportsToName: string
  readonly jobFamily: string
  readonly jobGrade: string
  readonly remark: string
  readonly description: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

export interface PositionList {
  readonly items: readonly PositionRecord[]
  readonly total: number
}

/**
 * 租户状态。契约给了**四个**值（比其他域多一个 `FREEZE` 冻结态），生成物里是
 * `tenant.v1.Tenant_Status`。这里归一成小写词；`unknown` 保留「读到未指定/脏值」的情形，
 * 页面因此能把「未知」与「停用」分开显示，而不是把两者混成一个。
 */
export type TenantState = "on" | "off" | "freeze" | "unknown"

/**
 * 租户。**平台级数据**：没有租户隔离（表里没有 TenantID），列表跨租户全量、
 * 不分页（契约的 `total` 就是 items 长度）。
 *
 * `protected` 是前端的**保护标记**（id 为 platform）：后端会拒绝删除它
 * （400 `tenant/platform_protected`），页面据此把删除入口直接禁用并说明——
 * 而不是让用户点下去才吃到错误。
 */
export interface TenantRecord {
  readonly id: string
  readonly name: string
  readonly state: TenantState
  readonly remark: string
  readonly protected: boolean
  readonly createdAt: number | null
  readonly updatedAt: number | null
}

export interface TenantList {
  readonly items: readonly TenantRecord[]
  readonly total: number
}

/**
 * 已取到的机密。**只有「按 ID 取到」这一种到达方式**——机密是受限资源，契约里
 * 没有 List RPC（`GET /v1/secret` 实测 404），所以页面不能做成列表，只能检索。
 * 这不是页面偷懒，是后端的访问姿态：知道 ID 才拿得到，也就无法枚举。
 *
 * `content` 是明文（后端不做遮罩），遮罩只发生在展示层——由页面决定「先不显示、
 * 点一下才显示」，并在切换 ID 时自动收回。
 */
export interface SecretRecord {
  readonly id: string
  readonly name: string
  /** 明文机密内容。展示层必须默认遮罩 */
  readonly content: string
  /** 归属租户（后端从 ctx 租户隔离后读到的那一条） */
  readonly tenantId: string
  /** 本次读取的操作者名——审计语义，后端在响应里回填 */
  readonly viewer: string
}

/**
 * 收件状态。契约里是**自由字符串**（proto 只给 `string status`），但 biz 现在有
 * 白名单：用户能自己设的只有 UNREAD / READ（2026-12-15 修，见后端判据
 * `TestInbox_MarkStatusWhitelist`）；DELETED 由「从收件箱删除」软删写入，
 * REVOKED 是发送方撤销的语义。
 *
 * 因此 `unknown` 只应出现在两种情况下：历史脏数据（修复前写进去的），或后端将来
 * 新增了状态。页面把它单独显示成「未知状态」，不猜成已读或未读。
 */
export type InboxState = "unread" | "read" | "deleted" | "revoked" | "unknown"

/**
 * 收件箱条目。**每收件人一份**：同一条消息发给 3 个人就是 3 条记录，id 形如
 * `<tenant>:msg:<uuid>:<userID>`。
 *
 * **用户作用域**：后端四个入口（get / markRead / markStatus / delete）都按
 * `recipient_user_id = 当前用户` 过滤，越权一律 404（不区分「不存在」与「不是你的」）。
 */
export interface InboxItem {
  readonly id: string
  readonly messageId: string
  readonly senderUserId: string
  readonly title: string
  readonly content: string
  readonly state: InboxState
  /** 已读时间（epoch 毫秒）；未读为 null */
  readonly readAt: number | null
  readonly createdAt: number | null
}
