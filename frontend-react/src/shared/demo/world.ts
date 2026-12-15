import type { Random } from "./random"
import type {
  DictEntry,
  DictType,
  GetSecretResponse,
  Language,
  ListDictEntriesResponse,
  ListDictTypesResponse,
  ListLanguagesResponse,
  ListMenusResponse,
  ListOrgUnitChildrenResponse,
  ListOrgUnitsResponse,
  ListPositionsResponse,
  ListTasksResponse,
  ListTaskTypeNamesResponse,
  ListTenantsResponse,
  ListUserInboxResponse,
  Menu,
  OrgUnit,
  Position,
  Recipient,
  Task,
  Tenant,
  User
} from "@/api/generated/model"
import type { AuditEvent, AuditPage, DistributionItem, Overview, TrendPoint } from "@/shared/api/domain"
import type { AuditFilter } from "@/shared/api/endpoints"
import { createRandom } from "./random"

/**
 * 演示数据：一个自带时钟的小世界，在页面上必须始终标明「演示」。
 *
 * 日级汇总（概览、30 天趋势、近 30 天分布）与逐条事件是两套独立生成的数据：
 * 汇总按工作日/周末节律直接给出，事件只回溯最近几个小时。两者在「今天」上
 * 同步——每条新事件都会推进今天的计数。
 */

const DAY_MS = 86_400_000
const TREND_DAYS = 30
const INITIAL_BACKLOG = 320
const MAX_BACKLOG = 6000
/** 演示用户：角色名取后端真实角色（admin / superadmin / viewer），便于与实时环境对照 */
const DEMO_USERS: readonly User[] = [
  {
    id: "u-admin",
    username: "admin",
    roles: ["admin", "superadmin"],
    created_at: "2026-01-06T09:12:00Z",
    updated_at: "2026-11-28T14:03:00Z"
  },
  {
    id: "u-alice",
    username: "alice",
    roles: ["viewer"],
    created_at: "2026-02-18T11:40:00Z",
    updated_at: "2026-10-02T08:21:00Z"
  },
  {
    id: "u-bob",
    username: "bob",
    roles: ["viewer"],
    created_at: "2026-03-27T16:05:00Z",
    updated_at: "2026-09-19T10:44:00Z"
  },
  {
    id: "u-carol",
    username: "carol",
    roles: ["admin"],
    created_at: "2026-05-09T07:30:00Z",
    updated_at: "2026-11-11T13:16:00Z"
  },
  {
    id: "u-dave",
    username: "dave",
    roles: ["viewer"],
    created_at: "2026-07-21T20:55:00Z",
    updated_at: "2026-08-03T09:02:00Z"
  },
  {
    id: "u-erin",
    username: "erin",
    roles: ["viewer"],
    created_at: "2026-09-14T12:18:00Z",
    updated_at: "2026-12-01T17:39:00Z"
  }
]

/**
 * 演示菜单树：与真实后端的菜单表同形状（自引用 children、TYPE_ 与 STATUS_ 枚举、
 * RFC 3339 时间戳），页面因此走与实时模式完全相同的映射与校验路径。
 * 结构取 bald-admin 现有域，含一个 CATALOG、三个 MENU、一个 BUTTON，
 * 以及一个 STATUS_OFF 节点（停用态在演示里也要看得见）。
 */
const DEMO_MENUS: readonly Menu[] = [
  {
    id: "m-sys",
    type: "TYPE_CATALOG",
    name: "sys",
    title: "系统管理",
    icon: "settings",
    order: 10,
    status: "STATUS_ON",
    created_at: "2026-01-06T09:12:00Z",
    updated_at: "2026-11-28T14:03:00Z",
    children: [
      {
        id: "m-sys-user",
        parent_id: "m-sys",
        type: "TYPE_MENU",
        name: "sys.user",
        title: "用户",
        path: "/users",
        component: "UserList",
        icon: "users",
        order: 10,
        status: "STATUS_ON",
        created_at: "2026-01-07T10:02:00Z",
        updated_at: "2026-10-02T08:21:00Z",
        children: [
          {
            id: "m-sys-user-create",
            parent_id: "m-sys-user",
            type: "TYPE_BUTTON",
            name: "sys.user:create",
            title: "新建用户",
            order: 10,
            status: "STATUS_ON",
            remark: "按钮权限点",
            created_at: "2026-01-07T10:05:00Z",
            updated_at: "2026-09-19T10:44:00Z"
          }
        ]
      },
      {
        id: "m-sys-menu",
        parent_id: "m-sys",
        type: "TYPE_MENU",
        name: "sys.menu",
        title: "菜单",
        path: "/menus",
        component: "MenuList",
        icon: "list-tree",
        order: 20,
        status: "STATUS_ON",
        created_at: "2026-01-08T11:30:00Z",
        updated_at: "2026-11-11T13:16:00Z"
      },
      {
        id: "m-sys-audit",
        parent_id: "m-sys",
        type: "TYPE_MENU",
        name: "sys.audit",
        title: "审计",
        path: "/audit",
        component: "AuditLog",
        icon: "scroll",
        order: 30,
        status: "STATUS_ON",
        created_at: "2026-02-18T11:40:00Z",
        updated_at: "2026-08-03T09:02:00Z"
      }
    ]
  },
  {
    id: "m-content",
    type: "TYPE_CATALOG",
    name: "content",
    title: "内容",
    icon: "folder",
    order: 20,
    status: "STATUS_ON",
    created_at: "2026-03-27T16:05:00Z",
    updated_at: "2026-12-01T17:39:00Z",
    children: [
      {
        id: "m-content-lang",
        parent_id: "m-content",
        type: "TYPE_MENU",
        name: "content.language",
        title: "语言",
        path: "/languages",
        component: "LanguageList",
        order: 10,
        status: "STATUS_OFF",
        remark: "暂停维护，等二期迁移",
        created_at: "2026-05-09T07:30:00Z",
        updated_at: "2026-12-01T17:39:00Z"
      }
    ]
  }
]

/**
 * 演示语言列表：与后端种子同构（zh-CN 默认、en-US、zh-TW），再补两条新语言，
 * 其中一条停用——停用态在演示里也要看得见，否则页面的状态列没有可验样本。
 */
const DEMO_LANGUAGES: readonly Language[] = [
  {
    id: "zh-CN",
    language_name: "中文（简体）",
    native_name: "简体中文",
    is_default: true,
    is_enabled: true,
    sort_order: 0,
    created_at: "2026-01-06T09:12:00Z",
    updated_at: "2026-11-28T14:03:00Z"
  },
  {
    id: "en-US",
    language_name: "英语",
    native_name: "English",
    is_enabled: true,
    sort_order: 1,
    created_at: "2026-01-06T09:12:00Z",
    updated_at: "2026-10-02T08:21:00Z"
  },
  {
    id: "zh-TW",
    language_name: "中文（繁体）",
    native_name: "繁體中文",
    is_enabled: true,
    sort_order: 100,
    created_at: "2026-02-18T11:40:00Z",
    updated_at: "2026-09-19T10:44:00Z"
  },
  {
    id: "ja-JP",
    language_name: "日语",
    native_name: "日本語",
    is_enabled: true,
    sort_order: 200,
    created_at: "2026-05-09T07:30:00Z",
    updated_at: "2026-11-11T13:16:00Z"
  },
  {
    id: "ko-KR",
    language_name: "韩语",
    native_name: "한국어",
    is_enabled: false,
    sort_order: 300,
    created_at: "2026-07-21T20:55:00Z",
    updated_at: "2026-12-01T17:39:00Z"
  }
] as readonly Language[]

/**
 * 演示字典：与后端种子同构（gender / status / yes_no 三组，8 条条目）。
 * 条目 ID 是 `typeCode:value` 的复合业务键——演示数据也照这个形状给，
 * 页面因此走与实时模式完全相同的映射与校验路径。
 * 其中 gender:unknown 带 numeric，另有一条带 remark，覆盖「数值」「备注」两列。
 */
const DEMO_DICT_TYPES: readonly DictType[] = [
  {
    id: "gender",
    type_name: "性别",
    sort_order: 1,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-11-19T09:31:00Z"
  },
  {
    id: "status",
    type_name: "状态",
    sort_order: 2,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-11-19T09:31:00Z"
  },
  {
    id: "yes_no",
    type_name: "是否",
    sort_order: 3,
    enabled: true,
    created_at: "2026-02-14T07:05:00Z",
    updated_at: "2026-10-30T15:12:00Z"
  }
]

/**
 * 演示任务：三条任务覆盖三种 type，其中一条停用、一条 running。
 *
 * `running` 在后端是**进程内状态**（内存 map，重启即 false），演示里给一条 true
 * 是为了让「运行中 / 未运行」两种渲染都走得到，不代表真实调度发生过。
 * 其余条目**省略** running / enable：protojson 不输出 false，演示数据照真实形状走。
 */
/**
 * 演示组织树。**懒加载形状**照后端契约：根列表只给根、`children` 不预填，
 * 展开某个节点时才走 children 接口。所以这里存的是「扁平节点表 + parent_id」，
 * 由下面的 orgChildren 在调用时按父节点筛出直接子节点——不是一棵预先接好的树。
 *
 * 字段形状也照真实响应：type 用带前缀枚举名（TYPE_*）、status 用 STATUS_*、
 * 缺省的 leader/description 直接不写（protojson 省略空值），让映射层走真实分支。
 */
const DEMO_ORG_UNITS: readonly OrgUnit[] = [
  {
    id: "t-default:acme",
    code: "acme",
    name: "Acme 集团",
    type: "TYPE_COMPANY",
    path: "/acme",
    status: "STATUS_ON",
    sort_order: 1,
    leader_name: "陈望",
    remark: "总部",
    created_at: "2026-01-08T03:12:00Z"
  },
  {
    id: "t-default:eng",
    code: "eng",
    name: "研发中心",
    type: "TYPE_DIVISION",
    parent_id: "acme",
    path: "/acme/eng",
    status: "STATUS_ON",
    sort_order: 1,
    leader_name: "林溯",
    created_at: "2026-01-08T03:20:00Z"
  },
  {
    id: "t-default:sales",
    code: "sales",
    name: "销售中心",
    type: "TYPE_DIVISION",
    parent_id: "acme",
    path: "/acme/sales",
    status: "STATUS_ON",
    sort_order: 2,
    leader_name: "周砚",
    created_at: "2026-01-08T03:24:00Z"
  },
  {
    id: "t-default:platform",
    code: "platform",
    name: "平台部",
    type: "TYPE_DEPARTMENT",
    parent_id: "eng",
    path: "/acme/eng/platform",
    status: "STATUS_ON",
    sort_order: 1,
    leader_name: "赵珩",
    created_at: "2026-02-02T06:40:00Z"
  },
  {
    id: "t-default:backend",
    code: "backend",
    name: "后端组",
    type: "TYPE_TEAM",
    parent_id: "platform",
    path: "/acme/eng/platform/backend",
    status: "STATUS_ON",
    sort_order: 1,
    created_at: "2026-02-02T07:05:00Z"
  },
  {
    id: "t-default:frontend",
    code: "frontend",
    name: "前端组",
    type: "TYPE_TEAM",
    parent_id: "platform",
    path: "/acme/eng/platform/frontend",
    status: "STATUS_ON",
    sort_order: 2,
    created_at: "2026-02-02T07:08:00Z"
  },
  // 停用部门：演示里也要看得见停用态（与语言/字典两页同口径）
  {
    id: "t-default:legacy",
    code: "legacy",
    name: "遗留系统部",
    type: "TYPE_DEPARTMENT",
    parent_id: "eng",
    path: "/acme/eng/legacy",
    status: "STATUS_OFF",
    sort_order: 9,
    remark: "待裁撤",
    created_at: "2026-02-11T02:00:00Z"
  },
  {
    id: "t-default:east",
    code: "east",
    name: "华东大区",
    type: "TYPE_REGION",
    parent_id: "sales",
    path: "/acme/sales/east",
    status: "STATUS_ON",
    sort_order: 1,
    leader_name: "周砚",
    created_at: "2026-03-01T01:30:00Z"
  },
  {
    id: "t-default:east-sh",
    code: "east_sh",
    name: "上海办事处",
    type: "TYPE_BRANCH",
    parent_id: "east",
    path: "/acme/sales/east/east_sh",
    status: "STATUS_ON",
    sort_order: 1,
    created_at: "2026-03-01T01:44:00Z"
  },
  {
    id: "t-default:lab",
    code: "lab",
    name: "前沿实验室",
    type: "TYPE_PROJECT",
    path: "/acme/lab",
    status: "STATUS_ON",
    sort_order: 3,
    remark: "独立核算",
    created_at: "2026-04-15T09:00:00Z"
  }
]

/**
 * 演示职位。平表，但带两个引用（所属组织 / 汇报上级）；名称由演示世界按 code 回填，
 * 与后端 `enrichPositions` 同形状——页面因此走同一套映射。
 *
 * 刻意包含三种「容易漏掉的组合」：
 *   - 有没有上级（`reports_to_position_id` 缺省 = protojson 省略）；
 *   - 关键岗位 + 停用（停用仍可能被标为关键）；
 *   - headcount 缺省（0 会被省略，页面必须显示成 0 而不是「—」）。
 */
const DEMO_POSITIONS: readonly Omit<Position, "org_unit_name" | "reports_to_position_name">[] = [
  {
    id: "t-default:pos:eng_head",
    code: "eng_head",
    name: "研发负责人",
    type: "TYPE_MANAGER",
    status: "STATUS_ON",
    org_unit_id: "eng",
    headcount: 1,
    is_key_position: true,
    sort_order: 1,
    level: 2,
    job_family: "技术",
    job_grade: "M2",
    remark: "关键岗位",
    created_at: "2026-02-03T02:10:00Z"
  },
  {
    id: "t-default:pos:eng_arch",
    code: "eng_arch",
    name: "首席架构师",
    type: "TYPE_LEADER",
    status: "STATUS_ON",
    org_unit_id: "platform",
    reports_to_position_id: "eng_head",
    headcount: 2,
    is_key_position: true,
    sort_order: 2,
    level: 3,
    job_family: "技术",
    job_grade: "P7",
    created_at: "2026-02-05T06:30:00Z"
  },
  {
    id: "t-default:pos:eng_dev",
    code: "eng_dev",
    name: "研发工程师",
    type: "TYPE_REGULAR",
    status: "STATUS_ON",
    org_unit_id: "platform",
    reports_to_position_id: "eng_head",
    headcount: 8,
    sort_order: 3,
    level: 1,
    job_family: "技术",
    job_grade: "P5",
    created_at: "2026-02-05T06:40:00Z"
  },
  {
    id: "t-default:pos:sales_head",
    code: "sales_head",
    name: "销售负责人",
    type: "TYPE_MANAGER",
    status: "STATUS_ON",
    org_unit_id: "sales",
    headcount: 1,
    is_key_position: true,
    sort_order: 4,
    level: 2,
    job_family: "销售",
    job_grade: "M2",
    created_at: "2026-02-06T01:20:00Z"
  },
  // 停用但仍标为关键（组合本身合法，页面不该把它藏起来）
  {
    id: "t-default:pos:legacy_lead",
    code: "legacy_lead",
    name: "遗留系统负责人",
    type: "TYPE_LEADER",
    status: "STATUS_OFF",
    org_unit_id: "legacy",
    is_key_position: true,
    sort_order: 9,
    level: 2,
    remark: "随遗留系统部一起裁撤",
    created_at: "2026-02-20T03:00:00Z"
  },
  {
    id: "t-default:pos:intern",
    code: "intern",
    name: "实习生",
    type: "TYPE_INTERN",
    status: "STATUS_ON",
    org_unit_id: "platform",
    reports_to_position_id: "eng_dev",
    sort_order: 10,
    level: 1,
    job_family: "技术",
    created_at: "2026-06-01T08:00:00Z"
  }
]

function demoPositionName(code: string): string {
  return DEMO_POSITIONS.find(p => p.code === code)?.name ?? ""
}

function demoOrgUnitName(code: string): string {
  return DEMO_ORG_UNITS.find(u => u.code === code)?.name ?? ""
}

/** 职位列表：按 code 回填两个名称（对齐后端 enrichPositions 的两次批量查询）。 */
function demoPositions(): ListPositionsResponse {
  const items = DEMO_POSITIONS.map(p => ({
    ...p,
    org_unit_name: demoOrgUnitName(p.org_unit_id ?? ""),
    reports_to_position_name: demoPositionName(p.reports_to_position_id ?? "")
  })) as Position[]
  return { items, total: items.length }
}

/**
 * 演示租户。**平台语义**：跨租户，包含受保护的 platform 与一条冻结态（FREEZE），
 * 让页面三种状态 + 保护标记都能被看到。
 *
 * 与其它演示数据同口径：status 用契约的枚举名（STATUS_*），缺省字段直接省略。
 */
const DEMO_TENANTS: readonly Tenant[] = [
  {
    id: "platform",
    name: "平台租户",
    status: "STATUS_ON",
    remark: "平台管理上下文",
    created_at: "2026-01-02T00:00:00Z"
  },
  {
    id: "t-default",
    name: "默认租户",
    status: "STATUS_ON",
    created_at: "2026-01-02T00:05:00Z"
  },
  {
    id: "t-other",
    name: "第二租户",
    status: "STATUS_OFF",
    remark: "多租户隔离验证用",
    created_at: "2026-01-02T00:10:00Z"
  },
  // 冻结态样本：只有租户域有这个状态，页面必须区分「停用」与「冻结」
  {
    id: "t-archive",
    name: "归档租户",
    status: "STATUS_FREEZE",
    remark: "已冻结，仅保留数据",
    created_at: "2026-04-20T03:00:00Z"
  }
]

function demoTenants(): ListTenantsResponse {
  return {
    items: [...DEMO_TENANTS],
    total: DEMO_TENANTS.length
  }
}

/**
 * 演示机密：与后端种子同 id / name（content 是另一串假值——真口令不该进演示数据）。
 * `secret(id)` 只按 ID 命中；未知 ID 返回 null，由数据层转成与真实后端同码的 404。
 */
const DEMO_SECRETS: readonly GetSecretResponse[] = [
  {
    id: "s-db-pwd",
    name: "数据库口令",
    content: "demo-db-pwd-1a2b3c",
    tenant_id: "t-default",
    viewer: "admin"
  },
  {
    id: "s-api-key",
    name: "开放平台密钥",
    content: "demo-ak-9f8e7d",
    tenant_id: "t-default",
    viewer: "admin"
  }
]

/**
 * 演示收件箱：三条，覆盖「未读 / 已读 / 已撤销」三种状态（撤销态来自发送方撤回，
 * 收件人可见但不可再改）。id 形状照抄真实后端 `<tenant>:msg:<uuid>:<userID>`。
 */
const DEMO_INBOX: readonly Recipient[] = [
  {
    id: "t-default:msg:demo-3:u-admin",
    message_id: "t-default:msg:demo-3",
    recipient_user_id: "u-admin",
    sender_user_id: "u-alice",
    title: "周报已提交",
    content: "本期周报已提交，请复核。",
    status: "UNREAD",
    created_at: "2026-12-15T02:40:00Z"
  },
  {
    id: "t-default:msg:demo-2:u-admin",
    message_id: "t-default:msg:demo-2",
    recipient_user_id: "u-admin",
    sender_user_id: "u-bob",
    title: "权限申请",
    content: "申请 /v1/secret/* 的读权限，用于值班排障。",
    status: "READ",
    read_at: "2026-12-14T09:12:00Z",
    created_at: "2026-12-14T08:55:00Z"
  },
  {
    id: "t-default:msg:demo-1:u-admin",
    message_id: "t-default:msg:demo-1",
    recipient_user_id: "u-admin",
    sender_user_id: "u-admin",
    title: "旧通知（已撤回）",
    content: "这条已被发送方撤回。",
    status: "REVOKED",
    created_at: "2026-12-13T06:00:00Z"
  }
]

const DEMO_ORG_PAGE_SIZE = 20

/** 根节点（parent_id 空）的演示分页——对齐「ListOrgUnits 只列根节点」。 */
function demoOrgRoots(page: number): ListOrgUnitsResponse {
  const roots = DEMO_ORG_UNITS.filter(u => (u.parent_id ?? "") === "")
  const start = Math.max(0, (page - 1) * DEMO_ORG_PAGE_SIZE)
  const items = roots.slice(start, start + DEMO_ORG_PAGE_SIZE) as OrgUnit[]
  return {
    items,
    meta: {
      total: String(roots.length),
      total_pages: Math.max(1, Math.ceil(roots.length / DEMO_ORG_PAGE_SIZE)),
      current_page: page,
      page_size: DEMO_ORG_PAGE_SIZE,
      current_size: items.length
    }
  }
}

/** 直接子节点（不递归）——对齐「ListOrgUnitChildren 只列直接子节点」。 */
function demoOrgChildren(parentCode: string): ListOrgUnitChildrenResponse {
  const items = DEMO_ORG_UNITS.filter(u => (u.parent_id ?? "") === parentCode) as OrgUnit[]
  return {
    items: [...items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    meta: {
      total: String(items.length),
      total_pages: 1,
      current_page: 1,
      page_size: Math.max(items.length, 1),
      current_size: items.length
    }
  }
}

const DEMO_TASKS: readonly Task[] = [
  {
    id: "cleanup",
    type_name: "cleanup",
    type: "PERIODIC",
    cron_spec: "0 3 * * *",
    task_payload: "{\"scope\":\"logs\"}",
    enable: true,
    task_options: "{\"queue\":\"default\"}",
    remark: "每日清理过期审计日志",
    running: true,
    created_at: "2026-03-02T02:10:00Z"
  },
  {
    id: "digest",
    type_name: "digest",
    type: "PERIODIC",
    cron_spec: "*/30 * * * *",
    enable: true,
    remark: "每半小时汇总一次运营指标",
    // running 缺席（不是写成 false）：真实 protojson 对 false 省略字段，
    // 演示数据必须照这个形状走，否则「false 兜底」这类缺陷测不出来。
    created_at: "2026-05-19T09:44:00Z"
  },
  {
    id: "warmup",
    type_name: "warmup",
    type: "DELAY",
    task_payload: "{\"tenant\":\"t-default\"}",
    // enable 也缺席：停用状态在真实响应里同样是省略（零值不输出）
    remark: "停用中：预热缓存",
    created_at: "2026-08-11T06:00:00Z"
  }
]

const DEMO_DICT_ENTRIES: readonly DictEntry[] = [
  {
    id: "gender:male",
    type_code: "gender",
    value: "male",
    label: "男",
    sort_order: 1,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-01-08T04:20:00Z"
  },
  {
    id: "gender:female",
    type_code: "gender",
    value: "female",
    label: "女",
    sort_order: 2,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-01-08T04:20:00Z"
  },
  {
    id: "gender:unknown",
    type_code: "gender",
    value: "unknown",
    label: "未知",
    numeric: 3,
    sort_order: 3,
    enabled: true,
    remark: "缺省兜底项",
    created_at: "2026-03-02T06:18:00Z",
    updated_at: "2026-11-19T09:31:00Z"
  },
  {
    id: "status:on",
    type_code: "status",
    value: "on",
    label: "启用",
    numeric: 1,
    sort_order: 1,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-01-08T04:20:00Z"
  },
  {
    id: "status:off",
    type_code: "status",
    value: "off",
    label: "禁用",
    numeric: 2,
    sort_order: 2,
    enabled: true,
    created_at: "2026-01-08T04:20:00Z",
    updated_at: "2026-01-08T04:20:00Z"
  },
  {
    id: "status:frozen",
    type_code: "status",
    value: "frozen",
    label: "冻结",
    numeric: 3,
    sort_order: 3,
    enabled: false,
    created_at: "2026-05-21T11:44:00Z",
    updated_at: "2026-12-02T08:09:00Z"
  },
  {
    id: "yes_no:y",
    type_code: "yes_no",
    value: "y",
    label: "是",
    numeric: 1,
    sort_order: 1,
    enabled: true,
    created_at: "2026-02-14T07:05:00Z",
    updated_at: "2026-02-14T07:05:00Z"
  },
  {
    id: "yes_no:n",
    type_code: "yes_no",
    value: "n",
    label: "否",
    numeric: 2,
    sort_order: 2,
    enabled: true,
    created_at: "2026-02-14T07:05:00Z",
    updated_at: "2026-02-14T07:05:00Z"
  }
]

const FIRST_ID = 58_412
const BASE_LOGINS = 386

/** 一天 24 小时的活跃度权重，夜间稀疏、午后最高 */
const HOUR_INTENSITY: readonly number[] = [
  0.12,
  0.08,
  0.06,
  0.05,
  0.05,
  0.08,
  0.18,
  0.45,
  0.85,
  1.25,
  1.35,
  1.2,
  0.9,
  1.3,
  1.4,
  1.35,
  1.2,
  0.95,
  0.7,
  0.6,
  0.55,
  0.45,
  0.3,
  0.18
]

const PEOPLE = [
  ["admin", 16],
  ["alice", 12],
  ["chen.wei", 9],
  ["li.na", 8],
  ["wang.qiang", 7],
  ["zhang.lei", 7],
  ["liu.yang", 6],
  ["chen.jing", 6],
  ["yang.fan", 5],
  ["zhao.min", 5],
  ["sun.hao", 4],
  ["zhou.jie", 4],
  ["wu.xin", 3]
] as const

const SERVICES = ["scheduler", "deploy-bot", "auditor"] as const

const OBJECTS = [
  ["user", 22],
  ["role", 14],
  ["menu", 10],
  ["dict_entry", 9],
  ["file", 8],
  ["message", 7],
  ["tenant", 6],
  ["plan", 6],
  ["task", 5],
  ["permission", 5],
  ["secret", 4],
  ["org_unit", 4]
] as const

const ACTIONS = [
  ["list", 30],
  ["get", 24],
  ["update", 18],
  ["create", 12],
  ["delete", 6],
  ["export", 4],
  ["control", 3],
  ["download", 3]
] as const

const USER_AGENTS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0"
] as const

const TENANTS = [
  ["t-default", 80],
  ["t-north", 12],
  ["t-south", 8]
] as const

const OP_DENY_REASONS = [
  "permission denied: role viewer cannot delete",
  "permission denied: tenant scope mismatch",
  "policy evaluation: no matching allow rule"
] as const

const OP_ERROR_REASONS = [
  "validation failed: required field missing",
  "conflict: record modified by another request",
  "upstream timeout after 3000ms"
] as const

const LOGIN_DENY_REASONS = ["invalid credentials", "account locked after 5 failures"] as const

/** 保留地址段（TEST-NET-3），只用于演示里的「可疑来源」 */
const SUSPECT_IP = "203.0.113.77"

interface DayStat {
  readonly date: string
  logins: number
  operations: number
}

export interface DemoWorld {
  overview: () => Overview
  /** 用户管理页的演示数据（只读：演示模式不支持写入） */
  users: () => readonly User[]
  /** 菜单管理页的演示数据（只读：演示模式不支持写入） */
  menus: () => ListMenusResponse
  /** 语言管理页的演示数据（只读：演示模式不支持写入） */
  languages: () => ListLanguagesResponse
  /** 字典类型列表的演示数据（只读：演示模式不支持写入） */
  dictTypes: () => ListDictTypesResponse
  /** 字典项：typeCode 非空时只返回该类型下的条目（对齐后端 Cache-Aside 分支） */
  dictEntries: (typeCode: string) => ListDictEntriesResponse
  /** 任务列表的演示数据（只读：演示模式不支持写入与控制） */
  tasks: () => ListTasksResponse
  /** 已注册的处理器类型名（对齐后端「无调度器返回空列表」的语义） */
  taskTypeNames: () => ListTaskTypeNamesResponse
  /** 组织单元根节点分页（只根、children 不预填） */
  orgUnitRoots: (page: number) => ListOrgUnitsResponse
  /** 某节点的直接子节点（不递归） */
  orgUnitChildren: (code: string) => ListOrgUnitChildrenResponse
  /** 职位列表（两个引用都已回填名称） */
  positions: () => ListPositionsResponse
  /** 按 ID 取机密；未知 ID 返回 null（对齐后端 404，不是列表） */
  secret: (id: string) => GetSecretResponse | null
  /** 收件箱（按时间倒序；演示模式不支持写操作） */
  inbox: () => ListUserInboxResponse
  /** 租户列表（平台级：跨租户全量、不分页） */
  tenants: () => ListTenantsResponse
  loginTrend: (days: number) => TrendPoint[]
  operationActions: () => DistributionItem[]
  loginStatus: () => DistributionItem[]
  recentEvents: (limit: number) => AuditEvent[]
  auditPage: (filter: AuditFilter, token: string | null, pageSize: number) => AuditPage
  subscribe: (listener: (event: AuditEvent) => void) => () => void
  start: () => void
  stop: () => void
}

export interface DemoWorldOptions {
  readonly seed?: number
  readonly now?: () => number
  /** 实时事件的间隔范围（毫秒） */
  readonly tickMs?: readonly [number, number]
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

function localDate(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function intensityAt(ms: number): number {
  return HOUR_INTENSITY[new Date(ms).getHours()] ?? 1
}

function hex(random: Random, length: number): string {
  let out = ""
  while (out.length < length) {
    out += Math.floor(random.next() * 16).toString(16)
  }
  return out
}

function splitByWeights(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0)
  const parts = weights.map(weight => Math.floor((total * weight) / sum))
  // 取整损失的余数补给第一项，保证各部分之和等于总数
  const allocated = parts.reduce((acc, part) => acc + part, 0)
  const [first] = parts
  if (first !== undefined) {
    parts[0] = first + (total - allocated)
  }
  return parts
}

export function createDemoWorld(options: DemoWorldOptions = {}): DemoWorld {
  const random = createRandom(options.seed ?? 20261211)
  const now = options.now ?? (() => Date.now())
  const [tickMin, tickMax] = options.tickMs ?? [1400, 5200]

  const startTime = now()
  const daily: DayStat[] = []
  const today = new Date(startTime)
  const dayProgress = Math.min(1, Math.max(0.04, (today.getHours() + today.getMinutes() / 60 - 7) / 13))

  for (let offset = TREND_DAYS - 1; offset >= 0; offset -= 1) {
    const dayStart = startTime - offset * DAY_MS
    const weekday = new Date(dayStart).getDay()
    const rhythm = (weekday === 0 || weekday === 6
      ? 0.46
      : 1) * (0.88 + random.next() * 0.24)
    let logins = Math.round(BASE_LOGINS * rhythm)
    let operations = Math.round(logins * (4.6 + random.next() * 1.4))
    if (offset === 0) {
      logins = Math.max(1, Math.round(logins * dayProgress))
      operations = Math.max(1, Math.round(operations * dayProgress))
    }
    daily.push({
      date: localDate(dayStart),
      logins,
      operations
    })
  }

  const lastDay = daily[daily.length - 1]
  if (lastDay === undefined) {
    throw new Error("demo world: daily series is empty")
  }
  // 「今天」这一行可变：每条新事件都推进它
  const latestDay: DayStat = lastDay

  const totals = daily.reduce(
    (acc, day) => ({ logins: acc.logins + day.logins, operations: acc.operations + day.operations }),
    { logins: 0, operations: 0 }
  )

  // 近 30 天分布：按权重拆分总数，各部分之和等于总数
  const statusCounts = new Map<string, number>()
  const [allow, deny, error] = splitByWeights(totals.logins, [944, 44, 12])
  statusCounts.set("allow", allow ?? 0)
  statusCounts.set("deny", deny ?? 0)
  statusCounts.set("error", error ?? 0)

  const actionWeights = ACTIONS.map(([, weight]) => weight)
  const actionCounts = new Map<string, number>()
  splitByWeights(totals.operations, actionWeights).forEach((part, index) => {
    const entry = ACTIONS[index]
    if (entry !== undefined) {
      actionCounts.set(entry[0], part)
    }
  })

  const userCount = 1240 + random.int(0, 90)
  const roleCount = 18

  function makeLogin(id: number, time: number, result: "allow" | "deny" | "error", subject: string, ip: string): AuditEvent {
    const reason = result === "allow"
      ? ""
      : result === "deny"
        ? random.pick(LOGIN_DENY_REASONS)
        : "mfa challenge expired"
    return {
      id: String(id),
      time,
      tenantId: "t-default",
      subject,
      object: "auth",
      action: "login",
      result,
      error: reason,
      ip,
      userAgent: random.pick(USER_AGENTS),
      requestId: `req_${hex(random, 12)}`,
      traceId: hex(random, 32),
      category: "login",
      sessionId: result === "allow"
        ? `sess_${hex(random, 16)}`
        : "",
      mfaStatus: result === "allow" && random.chance(0.68)
        ? "verified"
        : ""
    }
  }

  function makeOperation(id: number, time: number): AuditEvent {
    const roll = random.next()
    const result: "allow" | "deny" | "error" = roll < 0.966
      ? "allow"
      : roll < 0.992
        ? "deny"
        : "error"
    const subject = random.chance(0.12)
      ? random.pick(SERVICES)
      : random.weighted(PEOPLE)
    const ip = subject === "scheduler" || subject === "auditor"
      ? `10.8.0.${random.int(10, 12)}`
      : random.chance(0.7)
        ? `10.8.${random.int(12, 31)}.${random.int(2, 240)}`
        : `172.16.${random.int(4, 9)}.${random.int(2, 200)}`
    return {
      id: String(id),
      time,
      tenantId: random.weighted(TENANTS),
      subject,
      object: random.weighted(OBJECTS),
      action: random.weighted(ACTIONS),
      result,
      error: result === "allow"
        ? ""
        : result === "deny"
          ? random.pick(OP_DENY_REASONS)
          : random.pick(OP_ERROR_REASONS),
      ip,
      userAgent: random.pick(USER_AGENTS),
      requestId: `req_${hex(random, 12)}`,
      traceId: hex(random, 32),
      category: "operation"
    }
  }

  function makeEvent(id: number, time: number): AuditEvent {
    if (random.chance(0.13)) {
      const roll = random.next()
      const result = roll < 0.935
        ? "allow"
        : roll < 0.985
          ? "deny"
          : "error"
      return makeLogin(id, time, result, random.weighted(PEOPLE), `10.8.${random.int(12, 31)}.${random.int(2, 240)}`)
    }
    return makeOperation(id, time)
  }

  // 事件回溯最近几个小时：间隔随所在小时的活跃度变化
  const initial: AuditEvent[] = []
  let cursorTime = startTime
  for (let index = 0; index < INITIAL_BACKLOG; index += 1) {
    cursorTime -= ((6 + random.next() * 34) / intensityAt(cursorTime)) * 1000
    initial.push(makeEvent(FIRST_ID - index, Math.round(cursorTime)))
  }

  // 一段集中撞库，让「拒绝」在事件流与分布里看得见
  const burstStart = startTime - 35 * 60 * 1000
  const suspects = [
    "admin",
    "root",
    "admin",
    "test",
    "admin",
    "root",
    "admin"
  ] as const
  const history: AuditEvent[] = [...initial]
  suspects.forEach((subject, index) => {
    history.push(makeLogin(0, Math.round(burstStart + index * 5200), "deny", subject, SUSPECT_IP))
  })
  history.sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
  // 按时间倒序重排后重新编号：id 越大越新，与自增主键的语义一致
  const events: AuditEvent[] = history.map((event, index) => ({
    ...event,
    id: String(FIRST_ID - index)
  }))
  let nextId = FIRST_ID + 1

  const listeners = new Set<(event: AuditEvent) => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false

  function bump(map: Map<string, number>, key: string): void {
    map.set(key, (map.get(key) ?? 0) + 1)
  }

  function tick(): void {
    const time = now()
    const event = makeEvent(nextId, time)
    nextId += 1
    events.unshift(event)
    if (events.length > MAX_BACKLOG) {
      events.pop()
    }
    if (event.category === "login") {
      latestDay.logins += 1
      bump(statusCounts, event.result)
    } else {
      latestDay.operations += 1
      bump(actionCounts, event.action)
    }
    for (const listener of listeners) {
      listener(event)
    }
  }

  function schedule(): void {
    if (!running || timer !== null) {
      return
    }
    const delay = (tickMin + random.next() * (tickMax - tickMin)) / intensityAt(now())
    timer = setTimeout(() => {
      timer = null
      tick()
      schedule()
    }, delay)
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === "hidden") {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    } else {
      schedule()
    }
  }

  function matches(event: AuditEvent, filter: AuditFilter): boolean {
    return (filter.category === undefined || filter.category === "" || event.category === filter.category)
      && (filter.result === undefined || filter.result === "" || event.result === filter.result)
      && (filter.subject === undefined || filter.subject === "" || event.subject === filter.subject)
      && (filter.object === undefined || filter.object === "" || event.object === filter.object)
      && (filter.action === undefined || filter.action === "" || event.action === filter.action)
      && (filter.ip === undefined || filter.ip === "" || event.ip === filter.ip)
  }

  return {
    overview: () => ({
      userCount,
      roleCount,
      todayLogins: latestDay.logins,
      todayOperations: latestDay.operations
    }),
    loginTrend(days) {
      const size = days <= 0
        ? 7
        : Math.min(days, TREND_DAYS)
      return daily.slice(TREND_DAYS - size).map(day => ({ date: day.date, count: day.logins }))
    },
    operationActions() {
      return ACTIONS
        .map(([label]) => ({ label, count: actionCounts.get(label) ?? 0 }))
        .sort((a, b) => b.count - a.count)
    },
    users() {
      return DEMO_USERS
    },
    menus() {
      return {
        items: [...DEMO_MENUS],
        total: countDemoMenus(DEMO_MENUS)
      }
    },
    languages() {
      return {
        items: [...DEMO_LANGUAGES],
        total: DEMO_LANGUAGES.length
      }
    },
    dictTypes() {
      return {
        items: [...DEMO_DICT_TYPES],
        total: DEMO_DICT_TYPES.length
      }
    },
    dictEntries(typeCode) {
      const items = typeCode === ""
        ? DEMO_DICT_ENTRIES
        : DEMO_DICT_ENTRIES.filter(entry => entry.type_code === typeCode)
      return {
        items: [...items],
        total: items.length
      }
    },
    tasks() {
      return {
        items: [...DEMO_TASKS]
      }
    },
    // 演示世界没有调度器——照后端语义返回空列表（它区分「无调度器」与「无任务」，
    // 但契约只给列表，所以页面靠 control 的 503 才能区分；演示里两者都不存在）
    orgUnitRoots(page) {
      return demoOrgRoots(page)
    },
    orgUnitChildren(code) {
      return demoOrgChildren(code)
    },
    positions() {
      return demoPositions()
    },
    tenants() {
      return demoTenants()
    },
    // 受限资源：只按 ID 取。命中返回该条，未命中返回 null —— 与真实后端的
    // 404 同语义（页面因此不需要为演示/实时写两条分支）。
    secret(id) {
      return DEMO_SECRETS.find(item => item.id === id) ?? null
    },
    inbox() {
      return {
        items: [...DEMO_INBOX]
      }
    },
    taskTypeNames() {
      return { type_names: [] }
    },
    loginStatus() {
      return [
        { label: "allow", count: statusCounts.get("allow") ?? 0 },
        { label: "deny", count: statusCounts.get("deny") ?? 0 },
        { label: "error", count: statusCounts.get("error") ?? 0 }
      ]
    },
    recentEvents(limit) {
      return events.slice(0, limit)
    },
    auditPage(filter, token, pageSize) {
      // 游标是「本页起点 id 的上界」（i<id>）。events 头部随 tick 增长，
      // 裸 offset 会整行漂移；id 单调递增，锚点分页不受插入影响。
      const anchor = token === null
        ? Number.POSITIVE_INFINITY
        : Number(token.slice(1))
      const older = events.filter(event => Number(event.id) < anchor)
      const filtered = older.filter(event => matches(event, filter))
      const page = filtered.slice(0, pageSize)
      const last = page.at(-1)
      return {
        events: page,
        nextToken: filtered.length > pageSize && last !== undefined
          ? `i${last.id}`
          : null,
        total: events.filter(event => matches(event, filter)).length
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start() {
      running = true
      document.addEventListener("visibilitychange", onVisibilityChange)
      schedule()
    },
    stop() {
      running = false
      document.removeEventListener("visibilitychange", onVisibilityChange)
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
  }
}

/** 演示菜单的节点总数（含子孙）——与后端 ListMenus 的 total 语义一致 */
function countDemoMenus(nodes: readonly Menu[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countDemoMenus(node.children ?? []), 0)
}
