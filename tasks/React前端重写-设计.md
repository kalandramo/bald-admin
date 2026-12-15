# React前端重写

> 状态：一期（脚手架 + 登录 + 运行指挥台 + 审计流）已完成并通过全部门禁；
> 二期进行中：orval 契约层已接入（`UserService` / `MenuService` / `LanguageService` /
> `DictTypeService` + `DictEntryService` / `TaskService` / `OrgUnitService` / `PositionService` /
> `TenantService` / `SecretService` / `InboxService`），用户、菜单、语言、字典、任务、组织、
> 职位、租户、机密、收件箱十页已迁移；
> `frontend-react/` 已在 CI 观测面内（`frontend.yml` 的 `react` job）。
> 后续期（其余业务域 CRUD 迁移）见「实施计划」。
> 代码位置：仓库根 `frontend-react/`（与现有 Vue 前端 `frontend/` 并行，互不影响）。

## 术语表

| 中文 | 缩写 | 全称 / 说明 |
|---|---|---|
| 单页应用 | SPA | Single Page Application，本项目前端形态 |
| 服务端渲染 | SSR | Server-Side Rendering，本项目明确不做 |
| 基于角色的访问控制 | RBAC | Role-Based Access Control，后端授权模型 |
| JSON Web 令牌 | JWT | JSON Web Token，后端会话载体 |
| 服务器推送事件 | SSE | Server-Sent Events，后端 message 域推送面 |
| 数据读取协议 | REST | 后端 gin 面的 `/v1/*` HTTP 接口 |
| 开放网页应用兼容性 | ARIA | Accessible Rich Internet Applications 规范 |
| 网页内容无障碍指南 | WCAG | Web Content Accessibility Guidelines |
| 用户故事 | US-N | 本文档第一部分的需求编号形式 |
| 功能需求 | FR-N | 本文档第一部分的行为约束编号形式 |
| 绞杀者模式 | Strangler | 新旧系统路由级并存、逐域替换的迁移策略 |
| 游标分页 | — | 以服务端返回的 token/锚点翻页而非页码偏移 |
| 质量闸门 | — | 本仓库的 `ts-gate`（类型/lint/测试/构建）与 Impeccable（UI 反 AI 味扫描） |
| 设计令牌 | token | CSS 自定义属性承载的色板/字体/字号等设计常量 |
| 类型安全路由 | — | TanStack Router，路由与搜索参数全类型推断 |
| 服务端状态库 | — | TanStack Query，管理缓存、轮询、失效重取 |

---

## 一、产品需求

### 1. 概述

bald-admin 现有前端是基于 v3-admin-vite 的 Vue 3 应用。本需求将前端技术栈更换为
React，并优先交付一个具有未来科技感的**运行指挥台（数据大盘）**与配套登录、审计页面，
作为后续全量业务页面迁移的地基。

### 2. 目标

- G1：`frontend-react/` 可独立 `pnpm dev` 运行，登录/指挥台/审计三页在无后端环境（演示模式）
  与有后端环境（实时模式）下均可完整操作。
- G2：工程通过本仓库 `ts-gate` 全部阶段（typecheck/lint/test/build）。
- G3：UI 通过 Impeccable 源码与渲染扫描，0 findings。
- G4：图表、动效等重实现面替换为成熟库（Recharts/Motion/three-R3F），工程内不自建
  图表几何、动画引擎、日期解析等同类轮子。

### 3. 用户故事

- US-001 管理员登录
  作为管理员，我用后端账号登录，进入指挥台。
  验收：在浏览器中验证——填 admin/admin123（后端已启动时）提交后跳转到指挥台且顶栏出现用户名；
  密码可见切换可用；后端不可达时表单上方出现可读的错误文本且停留在登录页。
- US-002 无后端预览
  作为评估者，我在后端未启动时点击「用演示数据预览」进入指挥台完整体验。
  验收：在浏览器中验证——顶栏「演示」态高亮、页脚标注「演示数据（非真实后端）」、
  事件流持续出现新条目且刷新后行为一致。
- US-003 运行态势总览
  作为值班管理员，我进入指挥台即可看到用户/角色规模、今日登录与操作、近 7 天登录趋势、
  登录结果构成、操作类型分布与实时事件流。
  验收：在浏览器中验证——六个面板均有数据或明确的空态文案；6 秒轮询期间数字平滑变化不跳版。
- US-004 事件流可控
  作为值班管理员，我可以暂停事件流滚动以便阅读，也可以在全局关闭动效。
  验收：在浏览器中验证——暂停按钮点击后事件不再进入，恢复后补齐；系统开启
  「减弱动态效果」后补间数字直接显终值（代码路径已覆盖，真机开关未实测，见待解问题）。
- US-005 审计检索
  作为审计员，我按分类/结果/主体过滤审计记录、翻页并查看单条详情。
  验收：在浏览器中验证——过滤条件反映到 URL 查询串、分享 URL 后条件还原；翻页无重复行；
  详情对话框可用 Esc 关闭；后端真实模式下过滤参数与 `GET /v1/audit` 契约一致。

### 4. 功能需求

- FR-1 前端提供登录页，调用 `POST /v1/login` 换取令牌并调用 `GET /v1/auth/whoami` 建立会话。
- FR-2 会话令牌持久化到本地存储，页面刷新后自动恢复用户信息（whoAmI 重取）。
- FR-3 数据源开关（实时/演示）持久化；实时模式全部数据来自后端接口，演示模式来自本地演示世界。
- FR-4 指挥台以 6 秒周期轮询概览、趋势、两类分布与审计最近页；标签页不可见时暂停。
- FR-5 事件流按 id 去重、上限 60 条，超出即从尾部丢弃。
- FR-6 审计页过滤条件存入 URL 搜索参数并经 schema 校验；非法值回落默认。
- FR-7 审计页分页使用服务端游标（`paging.token`），回退上一游标可精确还原上一页。
- FR-8 所有后端响应在进入领域层前经运行时 schema 校验，不符即报「接口与契约不符」。
- FR-9 出现 401 时会话清除并自动跳转登录页，携带当前地址作为回跳目标。
- FR-10 图表、3D、动效使用成熟库实现；WebGL 不可用时活动核心降级为等价的静态示意。
- FR-11 装饰性动效默认关闭（仅在用户未声明减弱动效时启用），持续更新内容提供暂停控件。
- FR-12 三档断点（≥1152/≥768/<768）下无内容遮挡或不可读。

### 5. 非目标

- 不删除、不修改现有 Vue 前端与后端代码。
- 一期不迁移业务域 CRUD 页面（用户/角色/菜单等 20+ 页）。
- 不做服务端渲染、SEO、国际化（后端 i18n 域接口暂不接）。
- 不接入后端动态菜单路由（`GET /admin/v1/routes`），一期导航为固定两页；动态化在二期实施。
- 不实现 refresh token 静默续期（后端已提供 `POST /v1/auth/refresh`，列入开放问题）。

### 6. 设计考量

- 「炫酷/未来科技感」与「去 AI 味」存在张力：黑底霓虹青、发光阴影、渐变字、径向光晕
  正是 Impeccable 规则里的 AI 界面标志。方向定为**精密仪器感**——暖黑底、琥珀主色、
  钢蓝/朱红状态色、直角发丝线面板、等宽数字、真实数据密度、克制的动效。
- 大盘是常驻页面：视觉疲劳与信息密度要平衡，主读数（KPI/趋势）优先，装饰层（3D）居配角位。
- 演示模式必须诚实：所有演示数据位置均有标注，不冒充真实后端。

### 7. 技术考量

- 后端 JSON 为 protojson 语义：字段名 snake_case、零值字段省略、int64/uint64 为字符串、
  Timestamp 为 RFC 3339 字符串。前端契约层按此建模。
- 本仓库 `ts-gate` 的 lint 阶段只认 eslint；TypeScript 7（原生 tsgo）已 GA 但
  typescript-eslint 要求 `typescript <6.1`，故当前钉在 TS 6.0.3，升级路线见开放问题。
- pnpm 12 默认拦截发布未满 24 小时的包（`minimumReleaseAge`），选型时按此取版本，不放宽防护。
- 内网部署假设：字体、图标全部自托管（@fontsource / lucide-react npm 包），零 CDN 外链。

### 8. 成功指标

- 门禁五阶段全绿；单测 24 条全绿。
- Impeccable 源码 + 渲染 0 findings。
- 首屏 JS（不含懒加载的 3D 块）gzip ≈ 134 KB；指挥台交互无布局跳动（数字为等宽字体）。
- 浏览器验收截图：1600×900、1024×768、420×900 三档均无遮挡。

### 9. 待解问题（含本轮自行假设）

- 假设 A：以「演示模式」弥合后端未运行时的体验缺口，用户可接受（已实现，待反馈）。
- 假设 B：配色（暖黑+琥珀）由我选定，属于我的主观建议，可整体替换为其它令牌方案。
- 未决：orval（OpenAPI 代码生成工具）`client: 'react-query'` 与手写 zod 契约层的取舍——
  openapi 资产已由后端链路重生成且新鲜，二期 CRUD 页面开始前拍板。
- 未决：`prefers-reduced-motion` 真机验证、live 模式接真实后端的端到端验证（本会话后端未运行）。
- 未决：token 存放 localStorage 的 XSS 威胁面记录在案，若要求更高需后端支持 HttpOnly cookie。

---

## 二、设计取舍

### Abstract（摘要）

在不触碰 Vue 前端与后端的前提下，新建 React 单页应用地基：Vite 8 + React 19 +
TanStack Router/Query + Zustand + Zod + Tailwind v4，图表用 Recharts、动效用 Motion、
3D 用 three/React Three Fiber；交付登录、运行指挥台、审计流三页与演示数据模式，
全部通过本仓库既有质量门禁。

### Design（设计）

**分层**（依赖方向自上而下）：

```
app/        组装层：路由与守卫、外壳（顶栏/状态栏）、query-client
pages/      页面层：login / dashboard / audit，只组合 shared 与查询 hooks
shared/     能力层：api（契约+映射+传输）· auth · demo · events · hooks · lib · source · ui
```

`shared` 不得依赖 `pages`/`app`；页面不得跨用（audit 不 import dashboard）。
本轮审阅后已把 `BrandMark`（品牌标记）与 `safeRedirect`（回跳地址白名单）从 app 层
下移到 `shared/ui/brand.tsx`、`shared/auth/redirect.ts`，消除 `pages→app` 的反向依赖。

**数据流**：后端 JSON → zod schema（运行时校验）→ mapping（wire 转领域）→ TanStack Query
缓存 → 组件。演示模式绕过网络，由 `shared/demo/world.ts` 提供同签名数据；
数据源开关（`shared/source/queries.ts`）只影响 queryFn 取数路径，页面组件无感。

**会话失效回路**：查询 401 → `QueryCache.onError` 清 token → Shell 订阅 token 的 effect
检测到「live 且无 token」→ 带当前地址跳登录页。路由守卫（`beforeLoad`）负责冷进入，
effect 负责热失效，两处共用 `safeRedirect` 口径。

**组件策略（成熟优先）**：

| 能力 | 方案 | 性质 |
|---|---|---|
| 趋势图/结果环 | Recharts（AreaChart/PieChart） | 成熟库；曾有手写 SVG 贝塞尔几何版，本轮按「优先成熟组件」替换并删除自研路径数学 |
| 数字补间/微动效 | Motion（`animate` 值动画） | 成熟库；替换自研 rAF 补间 |
| 3D 活动核心 | three + R3F（React Three Fiber, three.js 的 React 渲染器） | 成熟库，工程内仅声明场景 |
| 详情弹层 | 原生 `<dialog showModal>` | 平台原生即「成熟组件」，Radix 化反而增重，保留 |
| 分组选择（数据源/时间范围） | 自研 Segmented（radiogroup 语义 + 方向键） | 25 行；Base UI/HeroUI 的同类件可二期整体换（Alternatives 有述） |
| 日期/数字格式化 | Intl（平台 API）+ 薄封装 | 平台原生；Temporal 尚未 Baseline 全支持 |
| HTTP 传输 | fetch + AbortSignal.timeout（平台 API） | 不引 axios 的唯一理由是 fetch 已满足超时/取消/头注入且零依赖；二期若整体切 orval 则随 mutator 走 |
| 校验 | Zod | 成熟库 |
| PRNG（演示随机源） | mulberry32 自实现（`shared/demo/random.ts`） | 25 行、要求确定性可复现；不引 seedrandom |

### Rationale（理由与弃案）

- **弃 Next.js/TanStack Start**：目标是挂在 gin 后面的登录态 SPA，无 SSR/SEO 诉求；
  引入全栈框架只增加部署面与心智负担。纯 Vite SPA 是 2026 年此类后台的主流共识。
- **弃 Ant Design 6（一期）**：antd 适合二期重表格 CRUD（从 Element Plus 迁移摩擦最小），
  但大盘的 HUD 观感与其设计体系相互拉扯；一期保持零组件库依赖，二期按页面类型混用。
- **弃 ECharts 选 Recharts**：ECharts 图型全、大数据强，但命令式实例需要自写
  init/dispose/ResizeObserver 胶水（`echarts-for-react` 维护稀疏——那又是「自行实现」）；
  Recharts 声明式、与 Tailwind 令牌直接用 CSS 变量贯通，本盘数据量（≤30 点/60 条）远不到
  ECharts 的性能优势区。若二期出现万点级时序，再引 ECharts 单独承载。
- **弃手写图表（本轮自我修正）**：一期初版自研了贝塞尔插值/圆弧路径与 rAF 补间，
  验证可行但与「优先成熟组件」的原则冲突——Recharts/Motion 接管后删除约 200 行自研
  几何与动画代码，仅保留 CSS 过渡与平台 API。
- **弃微前端（qiankun/wujie）**：同仓同鉴权的两套 SPA 用网关按路径分流即可并存；
  qiankun 3.0 刚发正式版、micro-app 仍 RC，运行时沙箱复杂度对这个场景不成比例。
- **自研 Segmented 而非组件库 RadioGroup**：交互面只有「两个按钮组 + 键盘」，
  Base UI（1.x 已稳）/HeroUI 的 RadioGroup 需要连带主题适配；记为二期统一评估项。

### Compatibility（兼容性）

- Vue 前端保持原样；两者开发端口错开（3333/5173），生产可由网关按路径前缀分流。
- 契约链路复用现有 `proto → openapi → 前端` 生成链：React 侧一期手写 zod 契约（字段与
  proto 逐字对齐），二期以 orval 生成 react-query hooks 替换 `shared/api/endpoints.ts`，
  页面与 domain 层不动。破坏性变更范围因此被限制在传输层。
- 脚手架代码已随 `18bbbab` 入库，本设计文档对应的改动在工作区待提交。

### Implementation（实现与验证）

- 门禁：`ts-gate`（dep_guard/typecheck/lint/test/build）五阶段 pass；单测 24 条
  （契约解析、HTTP 真服务错误路径、演示世界一致性、游标分页漂移回归、事件流原子并入）。
- 反 AI 味：Impeccable 对 `src/` 与渲染页 0 findings（先用已知烂页面验证过检测器有效）。
- 浏览器实测（Chromium 内核，ZCode 内置浏览器）：三档视口截图核对；键盘 Tab 首站为
  跳转链接；趋势图悬停读数；审计过滤进 URL、翻页零重叠、详情 dialog Esc 关闭；
  后端停止时 live 模式显示可读错误且自动回登录页（含新增的 token 订阅跳转）。
- 两轮独立审阅的全部 blocking 已修复并补回归测试（详见「开放问题与风险」的审阅对照小节）。

---

## 三、实现契约

### 摘要

三个路由、六个查询、一条会话链；无新表、无新后端接口（纯消费方）。

### 架构

本仓库没有针对前端的 `.arch.json` 全局分层契约；`backend/AGENTS.md` 的装配纪律只约束 Go 侧。
前端分层（app → pages → shared，shared 不反向依赖）为**人工审阅判定，非门禁判定**，
判据即上文 Design 一节；二期若引入跨包检查（如 dependency-cruiser 或 eslint boundaries 规则）
再落机器契约。

### 数据模型（前端领域类型）

`shared/api/domain.ts`：

| 类型 | 关键字段 | 语义 |
|---|---|---|
| Overview | userCount, roleCount, todayLogins, todayOperations | 概览四卡 |
| TrendPoint | date(YYYY-MM-DD), count | 登录趋势逐日点 |
| DistributionItem | label, count | 分布条目 |
| TokenPair | accessToken, expiresAt(epoch ms 或 null) | 登录会话 |
| CurrentUser | username, userId, tenantId, roles | 会话用户 |
| AuditEvent | 判别联合（operation/login/api/data_access/permission/unknown） | 审计记录；data_access 含 dataSource/dbUser（二期审阅补全） |
| AuditPage | events, nextToken, total | 游标分页结果 |

wire（snake_case）与 domain 分离：`contract.ts` zod schema 只在校验边界出现，
`mapping.ts` 是唯一 wire→domain 转换点，页面不得触碰 snake_case。

### API 设计（消费端点，非新增）

| 方法 | 路径 | 鉴权 | 用途 | 契约来源 |
|---|---|---|---|---|
| POST | /v1/login | 公开 | 换取令牌 | auth.proto AuthPublicService |
| GET | /v1/auth/whoami | 是 | 会话身份 | auth.proto AuthTokenService |
| POST | /v1/auth/logout | 是 | 吊销令牌 | auth.proto AuthLogoutService |
| GET | /v1/dashboard/overview | 是 | 概览 | dashboard.proto |
| GET | /v1/dashboard/login-trend?days=N | 是 | 趋势 | dashboard.proto |
| GET | /v1/dashboard/operation-actions | 是 | 操作分布 | dashboard.proto |
| GET | /v1/dashboard/login-status | 是 | 结果分布 | dashboard.proto |
| GET | /v1/audit?…&paging.page_size&paging.token | 是 | 审计列表 | audit.proto |

本需求未新增后端端点/字段，故不写 contract-routes/contract-fields 块（对账条目 0）。

### 错误处理

`shared/api/http.ts` 把一切失败归一为 `ApiFailure{ detail }`，detail 为判别联合：

| kind | 触发 | 页面行为 |
|---|---|---|
| network | 不可达/超时 | 「无法连接后端服务/请求超时」，可切演示 |
| http | 后端错误体 | 展示 message；`details[0].reason` 供程序化分支；401 走会话失效链 |
| contract | 响应形状不符 | 「接口返回与契约不符（字段路径）」 |

重试：network ≤2 次、5xx/contract ≤1 次、其余 4xx 不重试（`query-client.shouldRetry`）。

### 安全

- 回跳白名单 `safeRedirect`：仅站内相对路径，拒绝 `//` 与 `/\` 协议相对形态。
- 令牌存 localStorage（权衡记录：XSS 面 > 便利性，本盘为内网管理台；见开放问题）。
- 后端响应一律运行时校验后进领域层，杜绝 `as` 强转（当前工程 0 处非空断言、0 处业务 as）。

### 性能

- 轮询 6s 且受 Query 缓存控制；标签页隐藏暂停（Query 默认 + 演示世界 visibilitychange 双守）。
- 事件流 60 条封顶；Recharts 关入场动画（常驻页避免周期重排），Motion 补间只驱动数字文本。
- three 场景：脉冲环为固定 6 池复用；所有 useMemo 创建的几何体在卸载 effect 中 dispose；
  dpr 上限 1.5；`frameloop` 在无动效时为 demand。
- 代码分割：dashboard/audit/login 懒加载；three 只进 dashboard 块；无 backdrop-filter。

### 测试策略（映射）

| 需求 | 验证 |
|---|---|
| FR-1/2/9 | 浏览器实测（登录成功需真实后端，一期已验失败路径与恢复链；成功路径在 live 验收清单） |
| FR-4/5 | `shared/events/feed.test.ts`（去重、计数、上限截断） |
| FR-6/7 | `shared/demo/world.test.ts`（游标零重叠、锚点抗漂移、条件过滤、终止性）；URL 同步在浏览器实测 |
| FR-8 | `shared/api/mapping.test.ts`（零值省略补默认、形状不符拒绝、判别联合映射）；`http.test.ts`（真 HTTP 服务的 401 reason、contract、超时、不可达） |
| FR-10 | WebGL 降级为浏览器实测项（无 GPU 环境未测，见风险） |
| FR-11 | 代码审查 + CSS 媒体查询覆盖；真机开关未实测（见待解问题） |

### 实施计划

1. 一期（本文档，已完成）：地基 + 三页 + 演示模式 + 门禁全绿。
2. 二期（建议顺序，括号内为当前状态）：live 端到端验收 → 动态菜单路由接入
   （`GET /admin/v1/routes`）→ 用户/菜单/语言/字典/任务/组织/职位/租户/机密/收件箱十页迁移（**已完成**，
   orval 生成 hooks + zod，见下「二期已落地的一条经验」）→ 其余业务域批量迁移（角色不在
   `openapi.yaml` 的 tag 面里，待后端把角色管理面并进契约后再做）。
3. 三期：Vue 前端退役、CI（`.github/workflows/frontend.yml`）从「两个 job 并行」收敛为只剩 React 门禁。
   （React 的 CI 门禁已在二期接入：`react` job 覆盖类型 / lint / 单测 / 构建 / 契约漂移，
   与 Vue 的 `test` job 并行；退役时才删掉前者。）

### 开放问题与风险（含两轮审阅对照）

| 项 | 现状 | 处置 |
|---|---|---|
| 会话失效卡死错误态（审阅 R2-blocking） | 注释声称有会话监听但无实现 | 已修：Shell 订阅 token 自动跳登录（带 redirect），注释改为指向真实实现 |
| Segmented 角色非法（审阅 R2-blocking） | `role="radiogroupRef"`（重命名误伤） | 已修并全量 grep 复查同类误伤 |
| 事件流并发并入竞态（审阅 R1-blocking） | getState→setState 间隙重复计数 | 已修：并入逻辑移入同一 setState updater |
| three 几何体泄漏（审阅 R1-blocking） | useMemo 几何无 dispose | 已修：卸载 dispose，含源几何 |
| 演示游标漂移（审阅 R1/R2） | offset 游标遇头部插入必重行 | 已修：id 锚点游标 + 回归测试（tick 中翻页不重叠） |
| 契约缺 data_source/db_user（审阅 R2） | data_access 详情缺字段 | 已修：contract/domain/mapping/dialog 四处补齐 |
| KPI 环比依赖趋势接口 | 趋势未就绪时角标缺失（降级合理） | 维持；二期可让概览自带环比 |
| refresh 续期未用 | 过期只能重登（有 redirect 回跳，体验可接受） | 二期登录体系一并做 |
| TS 7 升级 | 被 typescript-eslint peer 卡住 | 跟踪上游；届时同步切 oxlint 提速门禁 |
| live 全链路与 reduced-motion | 本机后端未运行 / IAB 无法模拟媒体查询 | 列入验收清单，联调时补验 |
| WebGL 不可用降级 | 静态图已实现，无 GPU 环境未实测 | 验收清单 |
| ~~`Task.type` 是自由字符串~~ | **已修**（2026-12-15）：改为 proto enum `task.v1.TaskType`，值名刻意保持裸名以保 wire 兼容（`buf.yaml` 登记 `ENUM_VALUE_PREFIX` except）。判据 `TestTaskTypeToPB_BareNames` / `TestTaskTypeFromPB_UnspecifiedIsEmpty` + 前端「选项 == 生成枚举去掉 UNSPECIFIED」 | — |
| 机密**没有列表**（机密页暴露） | 契约只有 Get / Delete，`GET /v1/secret` 实测 404。这是受限资源的访问姿态（不可枚举），不是漏做；biz 层其实有 `List`，但不建议只为页面便利就把它暴露成 RPC | 页面按 ID 检索并写明原因。若将来真有批量运维需求，应由后端评估「只列元数据、不下发 content」的新接口 |
| 两个域对「枚举字符串」的约定不一致（组织页暴露） | `Menu.type` 是自由字符串、后端存裸名（`CATALOG`）；`OrgUnit.type` 是 proto enum、存带前缀名（`TYPE_COMPANY`）。前端提交时若发错形状会被 protojson 静默解析成 UNSPECIFIED | 前端在各自映射层归一（读两种都认、写按各自要求），并在 `OrgUnitKind` / `TaskKind` 注释里写明来源。**根治是统一约定**，但那要改 proto 或改存储，属后端改动 | 后端统一枚举形状时 |
| 组织单元的旧 `path` 数据 | 修复只作用于新写入：已落库的行仍是 `/t-default:acme` 形态 | 本仓该域无种子、无消费者，未附迁移脚本；消费者接入前需重新导入或一次性迁移 | 该域有真实存量数据时 |
| 职位「所属组织」没有全量接口（职位页暴露） | `GET /v1/org-units` 只给根节点、分页；子节点按 code 逐个调 `children`。职位表单要选任意组织，只能 BFS 逐层取 | `useOrgUnitIndex` 做 BFS（深度上限 8），注释写明了缺口与代价。组织规模到几百上千时应改用契约新增的全量/搜索接口 | 组织数增长到影响表单响应时 |
| 职位更新不校验 `org_unit_id` 是否存在（职位页暴露） | 创建校验（不存在 → 400），更新**不校验**——可能写出指向已删组织的悬挂引用 | 页面下拉只给真实存在的 code，不提供手填，降低触发面；根治要在 biz 的 Update 加校验（需先决定「历史脏数据是否要能被更新」） | 后端统一「引用完整性」时 |
| 窄视口（实测 359px）下顶栏的「实时 / 演示 / 进入全屏」被裁掉 | 这些控件的 `left` 在 737~886，而 `documentElement.scrollWidth === clientWidth`（无横向滚动条），说明被父容器 `overflow:hidden` 裁切——**手机上无法退出演示模式**。属 shell 既有缺口，非收件箱页引入 | 影响所有页面，改动需覆盖全部页的顶栏回归，故留作专项；本轮已在收件箱页内保证自身控件不折行 | 下一轮顶栏响应式专项 |
| 跨租户发消息：报 `delivered=1` 但收件人看不到 | 实测 admin(t-default) 发给 u-bob(t-other) → `delivered:1`、收件记录已写入，但 bob 的 `GET /v1/inbox` 返回空：记录按**发送方**租户落库，收件人查询被自己的租户过滤挡住 | 后端语义问题（收件记录的租户该取谁）。需先定产品口径：是禁止跨租户投递（发送时报错），还是按收件人租户落库 | 与后端一起裁决 |

> 二期已落地的一条经验（2026-12-14）：**orval 对自引用类型生成的 `children` 是
> `zod.array(zod.unknown())`**——递归 schema 它撑不住，于是「响应在进入领域层前必须经
> 运行时校验」（FR-8）只覆盖了第一层，深层节点可以带着任意形状混进来。处置不是放弃校验，
> 也不是手写第二份 DTO：从已生成的 `GetMenuResponse.shape.menu` 取出节点 schema，用它
> 对 `children` 逐层重跑（`mapping.ts` 的 `parseMenuNode`）。判据是页面测试里那条
> 「第三层的按钮节点也在」——它同时证明递归渲染与逐层映射成立。

> 二期第二条经验（2026-12-15）：**同一个仓里，「枚举怎么存」并不统一**——菜单/字典/租户
> 的存储侧是裸名（`ON`、`CATALOG`），组织/职位存的是带前缀枚举名（`STATUS_ON`、
> `TYPE_COMPANY`），而 `Task.type` 的枚举值名本身就是裸名。于是 `convert` 层直接查
> `Xxx_value[...]` 时，**只要约定对不上就全 miss → 零值 → protojson 省略字段**，客户端
> 连「这个租户是停用还是冻结」都看不到。
>
> 已按域逐个修过三次（菜单 type/status、组织 path 同源、租户状态读+写），当前口径是
> 「**读两种都认、写按该域自己的约定**」，每处都有判据。没有统一成一种写法，是因为那要
> 迁移存量数据（DB 里两套值形态并存），属独立改造；但**新加枚举字段时必须先确认该域的
> 存储约定**，否则会再犯。租户那次更严重：写侧 gin 发 `STATUS_OFF`、biz 只认 `OFF`，
> 「改状态」这个功能此前 100% 不可用。

> 实现后同步（2026-12-12）：初版设计（手写 SVG 图表 + rAF 补间 + axios 意向）在审阅与
> 「成熟组件优先」原则下修订为 Recharts + Motion + fetch 平台 API，axios 依赖已移除。
