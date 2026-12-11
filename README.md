# bald-admin

bald 框架的参考实现（前后端 monorepo）：一个可运行的管理后台，用真实业务
验证 bald 的认证、授权、多租户、审计与可观测性能力。

前后端合仓是契约同步的前置约束——proto 生成物跨目录直出前端，只在同仓内
持续成立。

## 布局

```
backend/    Go API 服务（module github.com/kalandramo/bald-admin）
frontend/   Vue 3 管理前端（v3-admin-vite 定制，pnpm）
```

## 契约同步

proto 是前后端唯一契约真相源（`backend/api/protos/<域>/v1/*.proto`，带全
google.api.http 注解；api 根只放 buf 配置，module 边界在 protos/）。生成链路
（全命令均在 `backend/api/` 下执行）：

1. Go 客户端：`buf generate` → `backend/api/gen/go/`（生成物按语言分层）
2. OpenAPI 面：`buf generate --template buf.openapi.gen.yaml` →
   `backend/internal/apiserver/assets/openapi.yaml`（OpenAPI v3，gnostic
   protoc-gen-openapi；`naming=proto` 保 snake_case 与后端 writePB 的
   protojson UseProtoNames 输出逐字段一致，`enum_type=string` 输出枚举名）。
   spec 由 `//go:embed` 编译进二进制，运行期 `GET /openapi.yaml` 可得
   （文档与代码版本零漂移；Swagger UI 不内嵌，Apifox/在线工具消费）
3. 前端 TS：`cd frontend && pnpm api:gen`（orval，tags 模式按 proto
   service 分文件 + axios-functions 平铺，读同一份 assets spec）→
   `frontend/src/api/generated/`

改 proto 后按 1→2→3 顺序重新生成，禁止手改生成物（assets/openapi.yaml
是生成物但入库——embed 编译期依赖）。新鲜度有闸强制：spec↔proto 由
`task -t gate.yml openapi`（CI 同款步骤）拦漂移，spec↔前端生成物由
frontend CI 的 contract drift check 兜底。

### 未契约化端点（手写保留）

- `POST /v1/file/upload`（multipart + 进度）、`GET /v1/file/{id}/download`
  （blob 流式）：传输形态不进契约（gateway 面的 JSON base64/bytes 是另一
  形态），是 REST 挂载面仅有的手写路由，见 `frontend/src/common/apis/files/`

原 B 类 8 域（auth / mfa / identity / dashboard / plan / permgroup / task /
message）已于 2026-11-26 全量迁入注解驱动——login/whoami 等已有 proto 契约、
生成 client 已含对应 service 文件；前端页面仍走手写层（`src/common/apis/*`），
切换到生成函数尚未进行。

### 前端消费约定

- 原 A 类 12 域的接口与类型 import 自 `@/api/generated/*`；原 B 类 8 域页面
  暂用手写层 `src/common/apis/*`（契约已生成化，待迁移）。错误体消费见
  `src/http/axios.ts`（message 展示 + `details[0].reason` 程序化出口）
- 后端枚举经 protojson 输出**枚举名**（如 `"STATUS_ON"`），前端用生成
  的枚举常量（`TenantStatus.STATUS_ON` 等）比对，勿用数字
- 生成类型与 DOM 全局名冲突时 import 别名（如 `File as V1File`）

## 开发

后端依赖已发布的 bald 及其子模块（精确版本见 `backend/go.mod`），
**clone 本仓库即可独立构建**，无需本地 bald 兄弟仓库。联调本地 bald 改动时
临时加 replace：`go mod edit -replace=github.com/kalandramo/bald=../../bald`。

```bash
# 后端
cd backend && go run ./cmd/bald-admin --config=configs/bald-admin.yaml

# 前端
cd frontend && pnpm install && pnpm dev
```

种子账号：admin/admin123、alice|bob/alice123。

## 验证

```bash
cd backend  && go build ./... && go test ./...
cd frontend && pnpm exec vue-tsc --noEmit && pnpm lint && pnpm test
```

提交前跑一次后端全量门禁（`gates-r02`）：

```bash
cd backend && task -t gate.yml gate
# 或单项：task -t gate.yml lint | race | vuln
```

三闸口径与 CI `.github/workflows/backend.yml` 的 `lint`/`race`/`vuln` 作业一致：
`lint` 用 pin 版 golangci-lint 的五类正确性检查（规则见 `backend/.golangci.yml`）；
`vuln` 扫代码可达漏洞；`race` 排除 `internal/apiserver/e2e`（该包共享全局状态、
依赖外部 redis，`-race` 下时序耦合会误判，其集成语义由 CI `test` 作业 + MinIO 覆盖）。
门禁放在独立的 `backend/gate.yml` 而非生成的 `taskfile.yml`——后者是 `bald gen app`
的 owned 产物，手改会被 `gen app --check` 判红。
