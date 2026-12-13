import type {
  AuditListWire,
  AuditRecordWire,
  DistributionWire,
  LoginTrendWire,
  OverviewWire,
  TokenPairWire,
  WhoAmIWire
} from "./contract"
import type { AuditEvent, AuditPage, AuditResult, CurrentUser, DistributionItem, Overview, TokenPair, TrendPoint, UserPage, UserRecord } from "./domain"
import type { ListUsersResponse, User } from "@/api/generated/model"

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
