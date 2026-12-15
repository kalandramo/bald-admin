# bald-admin React 前端

> **方向与边界**（声明见 [`../tasks/前端技术栈声明.md`](../tasks/前端技术栈声明.md)）：
> 本工程是前端唯一演进方向；Vue 侧（`../frontend`）已冻结，不再接受新页面 / 路由 / 接口调用。
> 后端接口的唯一事实来源是生成物（`backend` proto → `assets/openapi.yaml` → 生成客户端），
> 不得手写 wire DTO、URL 与枚举字面量。

bald-admin 管理台的 React 重写（进行中）：当前包含**登录页、运行指挥台（数据大盘）、审计流、
用户管理、菜单管理、语言管理、字典管理、任务管理、组织单元、职位管理、租户管理、机密管理、收件箱**十二个页面，用于替换现有 Vue 前端（`../frontend`，
已冻结；退役条件见声明）。本工程已在 CI 观测面内（`.github/workflows/frontend.yml` 的 `react` job）。
设计文档（选型理由、组件策略、契约与验收）：[`../tasks/React前端重写-设计.md`](../tasks/React前端重写-设计.md)。

## 技术栈（2026-12 选型）

**原则：优先成熟组件与平台原生能力，不自建图表/动画/校验轮子。**

| 层 | 选择 | 版本 |
|---|---|---|
| 框架 | React 19（View Transitions / ref-as-prop） | 19.3.1 |
| 构建 | Vite（Rolldown） | 8.4.2 |
| 语言 | TypeScript strict（见门禁说明） | 6.0.3 |
| 路由 | TanStack Router（code-based，搜索参数 zod 校验） | 1.171 |
| 服务端状态 | TanStack Query（6s 轮询 + 后台暂停） | 5.108 |
| 客户端状态 | Zustand（会话 / 数据源 / 事件流） | 5.1 |
| 边界校验 | Zod（后端 JSON 全部 parse 成领域类型） | 4.6 |
| 样式 | Tailwind v4（CSS-first `@theme` 设计令牌） | 4.3.5 |
| 图表 | Recharts（趋势面积图、结果环；声明式、直接吃 CSS 变量） | 3.11 |
| 动效 | Motion（数字补间；CSS 侧用 @starting-style 平台能力） | 15.0 |
| 3D | three + React Three Fiber（活动核心，懒加载） | r187 / 9.8 |
| 传输 | 平台 fetch + AbortSignal.timeout（零依赖；二期切 orval 时随 mutator 走） | — |
| 弹层 | 原生 `<dialog>` showModal（平台即成熟组件，不引 Radix） | — |
| Lint | @antfu/eslint-config（与 Vue 前端同风格：双引号、无分号） | ESLint 10 |
| 测试 | Vitest + Testing Library（24 条单测） | 5.1 |
| 包管理 | pnpm 12（`minimumReleaseAge` 防护不豁免） | lockfile v11 |

> 关于 TypeScript 7：原生 tsgo 已 GA，但 `typescript-eslint` 要求 `typescript <6.1`，
> 且本仓库 `ts-gate` 走 tsc + eslint。待上游支持后升 TS 7 + oxlint 可让门禁提速约一个数量级。

## 运行

```bash
pnpm install
pnpm dev          # http://localhost:5173，/v1 与 /admin/v1 反代 :8080（与 Vue 前端同口径）

# 后端（monorepo 另一侧）
cd ../backend && go run ./cmd/bald-admin --config=configs/bald-admin.yaml
# 种子账号 admin/admin123；后端不启动时，登录页可进「演示数据」模式完整体验
```

## 质量门禁

```bash
bash ~/.zcode/skills/ts-gate/scripts/ts_gate.sh --root . --json --build   # typecheck/lint/test/build
npx impeccable detect src                                                 # UI 去 AI 味（62 规则）
npx impeccable detect http://127.0.0.1:5173                               # 渲染后对比度/脚本错误
```

## 契约

后端 `proto → openapi → 生成 client` 链路保留。当前 `src/shared/api/` 是手写的
「zod 契约 + 映射」层，字段逐字对齐 proto（snake_case、protojson 零值省略、uint64 字符串、
Timestamp RFC3339）。`backend/internal/apiserver/assets/openapi.yaml` 重新生成后
（`cd backend/api && buf generate --template buf.openapi.gen.yaml`），可切 orval
`client: 'react-query'` 替换 endpoints 层，页面组件不动。

## 目录

```
src/
├── app/            外壳：路由/守卫、布局、query-client
├── pages/          login · dashboard（指挥台）· audit（审计）
└── shared/
    ├── api/        zod 契约、映射、HTTP 客户端、端点
    ├── auth/       会话（token 存储、登录流程）
    ├── demo/       演示世界（种子 PRNG，可复现）
    ├── events/     事件流 store + 总线（3D 脉冲）
    ├── hooks/      动效开关、时钟、元素尺寸、数字补间
    ├── lib/        格式、图表几何、中文标签表
    ├── source/     数据源切换（live/demo）+ TanStack Query hooks
    └── ui/         面板/按钮/分段选择/输入框/结果标记/状态组件
```

## 设计语言

暖黑（oklch 13.8%）+ 琥珀主色 + 钢蓝/朱红状态色；直角细边面板、等宽数字、真实数据密度。
刻意避开「黑底霓虹青 + 发光 + 渐变字」的 AI 模板感——Impeccable 扫描 0 findings。
动效默认尊重 `prefers-reduced-motion`，事件流提供暂停按钮。
