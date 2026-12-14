/**
 * 前端领域模型。与线上契约（contract.ts）分离：页面只认这里的类型，
 * 线上字段名、零值缺省这些传输层细节止步于映射函数。
 */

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
 * 任务类型。契约里 `Task.type` 声明为**自由字符串**（proto 没给 enum），
 * 所以这三个值没有生成物可依——它们对应后端 `taskbiz.TypePeriodic/TypeDelay/
 * TypeWaitResult` 三个常量。这是契约的一处缺口：封闭集只活在 Go 常量里，
 * 前端无法从生成物推断。修它要给 proto 加 enum（会动 wire 校验与模型转换），
 * 属后端改动，不在本页范围内；此处如实标注来源，不假装是生成物。
 */
export type TaskKind = "PERIODIC" | "DELAY" | "WAIT_RESULT"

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
