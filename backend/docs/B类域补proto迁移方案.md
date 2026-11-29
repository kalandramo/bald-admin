# B 类域补 proto 迁移方案

> 目标：把 8 个 httpOnly 域（auth / mfa / identity / dashboard / plan / permgroup / task / message）
> 的 REST 面从手写 handler 收敛到 A 类同款「proto 注解派生」链路，消除最后一批绑定/校验双轨。
>
> 本文是执行方案，不是已完成说明。事实基线取自 2026-11-26 工作树（8 域共 94 条路由）。

## 1. 目标态与边界

### 1.1 目标态（与 A 类逐字同构）

```
api/protos/<域>/v1/<域>.proto   ← google.api.http 注解 + buf.validate 规则（唯一真相源）
        │ buf generate
        ▼
api/gen/go/<域>/v1/*.pb.go
        │ gen domain --adopt
        ▼
handler/gin/<域>.bind.gen.go    ← Bind<Service>/接口（owned，禁手改）
routes/<域>.gen.go              ← RouteTable（owned）
handler/convert/<域>.gen.go     ← authz 动作投影（owned）
        │
        ▼
handler/gin/<域>.go             ← service 实现：validateMsg + biz + mapBizErr + PB 响应
domains/<域>d/domain.go         ← AuthedGroup + Bind* + RouteTable
```

域声明挂载范式（对标 `domains/languaged/domain.go:65-71`）：

```go
g := hgin.AuthedGroup(e, "", d.Authn(), d.Authz())
hgin.BindXxx(g, hgin.NewXxxService(biz), hgin.PBJSONOpts()...)
dom.RouteTable = routes.Xxx
```

### 1.2 明确的边界（本次不做什么）

| 不做 | 理由 |
|---|---|
| 不声明 `grpcBizPackage` / 不注册 gRPC Server / 不注册 gateway handler | 这 8 域当前**没有 gRPC 面**；补 proto 只是为了 REST 契约。对标 language / portal / cachemonitor：有 proto、无 `grpcBizPackage`、不设 `Services`。避免凭空生出 gRPC 实现义务与契约断言。 |
| 不改 biz 层签名 | 迁移只换传输适配层。biz 的 `tenantID/uid` 入参、Platform 上下文、`SetPublisher`/`SetScheduler` 注入点全部保留。 |
| 不动 SSE `/events`、asynq、cron | SSE 是独立 `transport.Server`（`:8090/events`，`bootstrap/sse.go`），不在 gin 上，与 REST 面正交；scheduler/publisher 在 biz 层注入，不受影响。 |
| 不改 `web.ErrorResponse` / `mapBizErr` 全局闸门 | 各域专属 reason（前端契约）保持在 service 实现里映射。 |

## 2. 现状盘点（8 域 / 94 路由）

| 域 | 路由数 | 公开路由 | 501 | 形态难点 | 建议 service 数 |
|---|---:|---:|---:|---|---:|
| dashboard | 4 | 0 | 0 | query `days` 手写 Atoi；响应均为聚合 DTO | 1 |
| permgroup | 7 | 0 | 0 | `children` 递归树；tenant 从 ctx | 2 |
| plan | 14 | 0 | 0 | query `plan_id`；三资源（plan/module/quota） | 3 |
| task | 11 | 0 | 0 | 运维动作（start-all 等）；scheduler 503 | 1 |
| identity | 15 | 1 | 2 | 公开 verify；Platform 跨租户豁免；ctx 取 tenant | 4 |
| mfa | 11 | 1 | 4 | 公开 challenge/verify；challenge store 注入；4 条 501 | 2 |
| message | 20 | 0 | 0 | 4 资源组、20 条；SSE publisher 注入（非 HTTP） | 4 |
| auth | 12 | 6 | 0 | 6 公开；logout 跳过 authz；ClientIP/UA 注入；base64 验证码；unix 时间戳 | 3 |

共同现状：全部 `e.Group("/v1")` + `authnMiddleware` + `auditMiddleware` + **路由级** `authzMW`（auth 无 audit、logout 无 authz）。
`AuthedGroup` 把它挪到组级，中间件闭包逐请求执行，语义等价（`mount.go:41-43` 已论证）。

## 3. 关键设计决策（按优先级）

### D1. 按「认证级别」拆 service —— 公开路由是最大结构性难点

`gen domain` 的 `Bind<Service>` 是**按 service 粒度**生成并挂到单一 `gin.IRouter` 的，一个 service 内无法对单条路由摘除中间件。因此凡含公开路由的域必须拆 service：

| 域 | 公开 service（挂裸 `e`） | authed service（挂 `AuthedGroup`） |
|---|---|---|
| auth | `AuthPublicService`：login / refresh / captcha / captcha.verify / register / validate（6） | `AuthTokenService`：tokens×4 / whoami（5）；`AuthLogoutService`：logout（1，跳 authz） |
| mfa | `MFAPublicService`：challenge/verify（1） | `MFAService`：其余 10（含 4 条 501） |
| identity | `IdentityPublicService`：credentials/verify（1） | `CredentialService`（7）/ `LoginPolicyService`（5）/ `ProfileService`（2 条 501） |

> **auth 的 logout 需新增一个挂载 helper**：现状它在 `authed` 组但显式跳过 authz（`auth.go:182-185`）。
> 在 `mount.go` 增加 `AuthnGroup(e, a)`（authn + audit，不挂 authz）供 `AuthLogoutService` 用。
> 注意 auth 现状**没有** auditMiddleware（登录链路自己写审计），迁移时若统一用 `AuthedGroup` 会新增审计行为——
> 要么接受（更完整），要么为 auth 定制不挂 audit 的变体；**二选一须显式决策**，不可无声漂移。

> **2026-11-26 规范评审标注（已知契约妥协，非领域设计）**：按 service 粒度拆分本应反映
> 领域边界，这里却因 `gen domain` 的 `Bind<Service>` 只挂单一 `IRouter`、无法对单条路由摘
> 中间件，被迫把「认证级别」泄漏进 proto service 划分。这是**框架能力缺口传导到 API 契约**，
> 与 AIP 的资源导向 service 划分相悖。本次为对齐 94 条路由工期予以保留，但登记为后续重构项：
>
> **长期正解**：参照本项目 `response_status` 自定义 option 的先例，在 `bald.rest.v1` 增加
> 认证策略 option（如 `auth_policy = PUBLIC / AUTHN_ONLY / AUTHD`），由 `gen domain` 据此在
> 生成层选择挂载点与中间件组。届时可移除本节的 service 拆分，`auth` 回归单一 `AuthService`，
> 公开路由由注解表达而非靠物理分 service。此项属框架侧改动，不在本方案批次内。
>
> **框架侧进度（2026-11-27，两阶段）**：
> - **阶段一（已落地，bald 仓）**：`bconf/proto/bald/rest/v1/annotations.proto` 新增 `AuthPolicy`
>   enum（`UNSPECIFIED / PUBLIC / AUTHN / AUTHE`）与方法级 option `auth_policy = 71081`；
>   `gen_domain_proto.go` 扫描并做值域校验（未知值生成期报红、声明无法识别也报红）。
>   缺省（含显式 `AUTH_POLICY_UNSPECIFIED`）严格等于现状——**Bind 签名、34 个 Bind 函数、
>   20 个域装配点、71 个 owned 生成物字节均不变**，CLI codegen 全量测试通过。
>   本仓 proto 已 import `bald/rest/v1/annotations.proto`（response_status 先例），buf 依赖无需改动。
> - **阶段二（未做，独立框架升级项）**：让 `gen domain` 按 per-RPC policy 生成挂载点
>   （改 `handlerBindTmpl` 签名 + `routesTableTmpl` + `appkit.Route`，全仓 `--adopt` 重写），
>   届时才能移除本节 service 拆分。阶段二的认证语义矩阵（裸 e / `AuthnGroup` / `AuthedGroup` /
>   `AuthedGroupWithObject` 特例）须逐项对齐现状，漏一项即静默改权限，不与客户迁移同批做。

### D2. 501 路由照常声明，service 返回 Unimplemented

mfa 4 条 + identity 2 条保留 proto RPC 与 http 注解，service 实现返回 `berrors.Unimplemented("mfa/not_implemented")` 等（reason 与现状一致），
由 `mapBizErr` → `httperr.CodeToHTTP` 出 501。gRPC 面不注册，无需实现桩。

> mfa 现状 `GET /backup-codes` 与 `POST /backup-codes` 两条路由共用 `ListBackupCodes` 名（`mfa.go:157-158`）。
> proto 一个 RPC 只能带一个 http 注解：拆成 `ListBackupCodes`(GET) + `CreateBackupCodes`(POST) 两条 501，
> 或把 POST 留作手写逃生口。建议前者（契约显式化）。

### D3. ctx 身份获取零障碍，但需一个共享 helper

现状各域用 `op()` / `tenantOf()` / `tid()` 闭包读 `authn.AuthClaimsFromContext(c.Request.Context())`。
迁移后 service 签名是 `(ctx, req)`，ctx 来自 `c.Request.Context()`，claims 已注入，照常读取即可。

建议在 `handler/gin` 增加共享 helper（避免 8 份重复）：

```go
func identityOf(ctx context.Context) (tenantID, userID, name string) {
    claims := authn.AuthClaimsFromContext(ctx)
    if claims == nil { return "", "", "" }
    return claims.TenantID, claims.Subject, claims.Name
}
```

规则：**所有 `tenant_id` / `user_id` 都不进 proto request**（防客户端伪造），一律从 ctx 取。
这与 A 类一致（A 类 biz 靠 `store.Where.T(ctx)` 注入，B 类 biz 显式入参，只是取法不同）。

### D4. auth 的 ClientIP / UserAgent 需要协议侧中间件桥接

`auth.go:42-43` 用 `c.ClientIP()` / `c.Request.UserAgent()` 覆盖 `Credential` 字段，service 层拿不到 gin.Context。
`middleware.go:47` 的 `securityaudit.WithClientInfo` 已注入审计上下文，但 auth 公开路由不挂该中间件。

方案：新增 `clientInfoMiddleware`，把 IP/UA 写入 ctx；`AuthPublicService.Login` 从 ctx 读后填充 biz 入参，
保持「服务端强制覆盖、不信 body」的语义不变。

### D5. 字段类型：时间戳按规范统一 `Timestamp`，计数保数字

> **2026-11-26 修订（业界规范对齐）**：原稿把「int64 字符串化」当作需要规避的缺陷，
> 建议用 `uint32` 保数字。这是方向性错误，已纠正。protobuf 官方 JSON 规范明确：
> 64 位整数输出为十进制**字符串**（如 `"1700000000"`），是为了避免 `>2^53` 时
> 被 JS 按 double 解析而静默丢精度——**字符串化是规范的正确行为，不是缺陷**。
> 本方案不再为迁就旧前端 JSON 形状而缩窄类型。

**决策（已定，无需再拍板）**：

| 现状字段 | proto 类型 | 依据 |
|---|---|---|
| `created_at` / `updated_at` / `read_at` / `expires_at` `int64` | **`google.protobuf.Timestamp`** | 规范输出 RFC3339 字符串（如 `2026-11-26T09:24:04Z`），A 类已全量采用（`tenant.proto:81`、`user.proto:68`、`file.proto:72` 等）。**不再选 `uint32` 保 unix 数字**——那会把时间语义降级为裸计数，与 A 类分裂 |
| `total int64`（count 类） | `uint32 total` | 保留。A 类全仓约定（`tenant.proto:99`、`permission.proto:118`），AIP-132 允许 `int32`/`int64`，此处 `uint32` 是项目约定而非规范要求，继续沿用保证一致 |
| `quota_value uint64` | **`uint64`（保原类型，不缩窄）** | 容量型字段缩成 `uint32` 是真实信息丢失（>2^32 即溢出）。protobuf 规范输出字符串，前端按字符串消费；若确实不需 64 位，须先确认上限再改 |
| `blocked_until int64`（unix 秒） | `uint32` | 保留（时长/截止点，量级远小于 2^32，无精度风险） |
| `message`/`success`/`valid`/`items` 等 gin.H key | 显式定义同名 proto 字段 | protojson `UseProtoNames=true`，snake_case 与现状 json tag 一致 |

**前端契约影响须显式处理**：`created_at` 等由数字（unix 秒）变为 RFC3339 字符串，是本次迁移**唯一允许的 JSON 形状差异**。
第 9 步 e2e 对比时，这些字段按 A 类既有时间戳格式断言，其余字段保持形状一致。前端 `types/api.ts` 需同步。

### D6. 错误 reason 必须逐域保形

现状各域 `writeXxxErr` 把 biz 哨兵映射为固定 reason（`plan/invalid_request`、`permission-group/not_found`、
`message/conflict`、`task/scheduler_unavailable`(503)、`identity/conflict`、`mfa/too_frequent`(429)、
`auth/bad_credential`(401) …）。这些是前端程序化消费的契约。

做法：service 实现里保留 `map<域>Err(err) error` 函数（返回 `*berrors.Error`，与 `mapBizErr` 同签名），
末尾 `return nil, mapBizErr(map<域>Err(err))`。**不要**把这些哨兵塞进全局 `mapBizErr`（会污染共享闸门）。

`bindErr`（400）不再由 service 写——生成绑定层已用 `web.ErrorResponse` 统一处理解析失败。

### D7. authz object 对齐（隐藏风险，必须验证）

补 proto 后 `gen domain` 会为每个 service 生成 `handler/convert/<域>.gen.go` 动作投影，并自动刷新
`authz/alias.gen.go` 的 `ObjectAliases`（gRPC 面 service 名归一化 ↔ HTTP 注解路径首段不一致时入表）。

现状 B 类策略行的 object 是复数路径名（`credentials`/`login-policies`/`tasks`/`messages`/`plan-modules`/
`permission-groups`/`policy-evaluation-logs`/`plans`/`inbox`/`recipients`/`dashboard`/`mfa`/`auth`）。
迁移后必须以 `gen domain` 实际产出的 alias 表为准**核对 `bootstrap.go` 的 seed 策略行**，
不一致就补行/改行，否则现网 403。此项列入每批的必检清单。

### D8. 空 body / query 绑定

- DELETE / GET / `revoke` 的空 body：proto request 无可绑定字段，`BindProtoRequest(c, req, "", ...)` 走通；
  `message.go:106-111` 的 `io.EOF` 特例需 e2e 复验。
- query 参数（dashboard `days`、plan `plan_id`、identity `user_id`/`identifier`）：proto 里声明为普通字段、
  不进 http path 注解，由 `BindProtoRequest` 从 query 取（A 类 `ListDictEntries.type_code` 已验证）。
  `days` 的手写 `Atoi` 容错改为 `uint32 days` + 默认值，在 service 里保留「<=0 回落 7」语义。

### D9. 测试改造

8 个 e2e helper 直接调 `hgin.RegisterX(e, authn, authz, biz)`（`t_w1_5_mfa:62` 等 10 处）。
迁移后改为 `BindX` + `AuthedGroup` 挂载，与 A 类 e2e 一致。`corefaces_test.go` 的 start*REST helper 同步。

## 4. 逐域迁移蓝图

### 4.1 dashboard（4 条，1 service，最低风险）

`api/protos/dashboard/v1/dashboard.proto`，`package go.bald.admin.dashboard.v1`，
service `DashboardService`：`GetOverview`、`GetLoginTrend`（`GET /v1/dashboard/login-trend`，query `days`）、
`GetOperationActions`、`GetLoginStatus`。响应 `Overview`/`TrendPoint`/`DistributionItem` 按 D5 定类型。

### 4.2 permgroup（7 条，2 service）

`PermissionGroupService`（5：create 201 / list tree / get / update / delete）+ `PolicyEvaluationLogService`（2：list / get）。
`Group.children` 在 proto 里用 `repeated Group children`（可递归消息）；`tenantID` 从 ctx。

### 4.3 plan（14 条，3 service）

`PlanService`（5）、`PlanModuleService`（5）、`PlanQuotaService`（4；无 Get）。
`ListModules` / `ListQuotas` 的 query `plan_id` 声明为请求字段；三处 create 加 201 注解。

### 4.4 task（11 条，1 service）

`TaskService` 11 个 RPC：CRUD 4 + count + types + start-all/stop-all/restart-all + control。
`ErrNoScheduler` → `Unavailable` 503 的映射放进 `mapTaskErr`。`scheduler` 注入（`assembly.go:217`）不动。

### 4.5 identity（15 条，4 service）

`IdentityPublicService`（verify，公开）、`CredentialService`（7）、`LoginPolicyService`（5）、
`ProfileService`（2 条 501）。`GetCredentialByIdentifier` / `VerifyCredential` 的
`contextx.WithPlatform(ctx)` 豁免在 service 里照常调用（ctx 传递链不变）。

### 4.6 mfa（11 条，2 service）

`MFAPublicService`（challenge/verify，公开）+ `MFAService`（10，含 4 条 501，按 D2 处理双 backup-codes）。
`tenantID`/`uid` 走 `identityOf(ctx)`；challenge store 注入不动。

### 4.7 message（20 条，4 service）

`MessageService`(7) / `MessageCategoryService`(6) / `InboxService`(5) / `RecipientService`(2)。
`SendMessage` 的匿名 struct 提升为 `SendMessageRequest`；`RevokeMessage` 空 body 按 D8 复验。
SSE 发布（`sse.go:194` `biz.SetPublisher`）完全不动。

### 4.8 auth（12 条，3 service，最后做）

`AuthPublicService`(6) / `AuthLogoutService`(1) / `AuthTokenService`(5)。
按 D1 定 auth 的中间件变体、D4 桥接 ClientIP/UA、D5 定 `blocked_until` 类型、
D6 保 401/429/503 reason。`Credential` 的 4 个无 json tag 字段提升为 proto 字段，
其中 `client_ip`/`user_agent` **不在 proto request 里**（服务端 ctx 注入）。

## 5. 分批执行计划

| 批次 | 域 | 路由 | 目的 | 状态（2026-11-26） |
|---|---|---:|---|---|
| 1 | dashboard + permgroup | 11 | 跑通完整链路（proto → buf → gen app/domain → service → 挂载 → e2e），验证 D5/D7 | 已落地，门禁全绿 |
| 2 | plan + task | 25 | 验证多 service、query 绑定、503 映射 | 已落地，门禁全绿 |
| 3 | identity + mfa | 26 | 验证公开路由拆分、501、ctx 身份、Platform 豁免 | 已落地，门禁全绿 |
| 4 | message + auth | 32 | 最后处理 4 service、SSE 共存、ClientIP/UA 桥接 | 已落地，门禁全绿 |

**8 域 94 条路由全部完成**，累计 23 个 proto service、`gen domain --check` 71 files in sync（原 47）。每批独立可回滚（`git revert` 该批 commit），前一批门禁全绿再进下一批。落地记录见 §9.4–§9.7。

## 6. 单批操作 checklist

1. 新建 `api/protos/<域>/v1/*.proto`：`import "google/api/annotations.proto";`、
   `"buf/validate/validate.proto"`、创建类再 import `"bald/rest/v1/annotations.proto";`
   并加 `option (.bald.rest.v1.response_status) = 201;`。package `go.bald.admin.<域>.v1`。
2. `cd api && buf generate`。
3. `appspec.json`：该域去掉 `"httpOnly": true`，加 `protoPackage` + `service`/`services`；
   保留 `goPackage` 与 `deps`；**不加** `grpcBizPackage`。
4. `go run github.com/kalandramo/bald/cli/cmd/bald gen app --spec appspec.json --adopt`
5. `go run github.com/kalandramo/bald/cli/cmd/bald gen domain --spec appspec.json --adopt`
6. 写 `handler/convert/<域>.go`（手写 DTO → PB 投影），参照 `convert/model.go`。
7. 改写 `handler/gin/<域>.go` 为 service 实现（`validateMsg` + biz + `map<域>Err` + `mapBizErr` + PB 响应）。
8. 改 `domains/<域>d/domain.go`：`AuthedGroup`/`Bind*`/`RouteTable`；公开 service 挂裸 `e`。
9. 改 e2e helper（`RegisterX` → `BindX` + 组挂载），跑该域全部 e2e，逐条对比**状态码 + JSON 形状**。
10. 核对 `alias.gen.go` 与 `bootstrap.go` seed 策略行（D7）；核对 `seed/policies.go` 的 httpOnly 注释。
11. 门禁：`go build ./... && go vet ./... && go test ./...` + `gate` 全套（含 `gen app/domain --check`、
    `convention check --fail-on-findings`），以及新增的 proto 契约门禁：
    自仓库根运行 `buf lint backend/api` + `buf breaking backend/api --against <基准>`（写法见 §6.5.3）。
    其中 `buf breaking` 是**每批必检**——identity 那次 `parent_id`→`code` 字段改名就属于它该拦下的破坏性变更。

## 6.5 业界规范符合度与有意偏离登记

> 2026-11-26 补充。评审基准：Google AIP-127（HTTP 映射）/132（List）/134（Update）、
> protobuf 官方 JSON 编码规范、buf lint/breaking CI 惯例。
> 原则：**符合项照做；偏离项必须显式登记理由，不能无声漏掉**。

### 6.5.1 符合规范（执行时不得回退）

- 每个 RPC 用 `google.api.http` 注解定义 HTTP 映射，作为 REST 唯一真相源 —— AIP-127。
- Create 类返回 201（`response_status` 注解）—— AIP-133 客户创建资源语义。
- `tenant_id`/`user_id` 由服务端 ctx 注入，不进 proto request —— 防伪造，AIP 与通用安全实践。
- 时间戳用 `google.protobuf.Timestamp`、计数用 `uint32`、容量型 64 位字段保 `uint64` —— protobuf JSON 规范 + A 类全仓约定（见 D5 修订）。
- 未实现能力返回 501 而非伪装 404 —— HTTP 状态码语义。

### 6.5.2 有意偏离（保留现状契约，登记备查）

| 项 | 规范要求 | 本方案做法 | 偏离理由 |
|---|---|---|---|
| List 分页 | AIP-132 **MUST** `page_size`/`page_token`，响应 `next_page_token` | 8 域大量 List 路由无分页字段，D8 只做 query 绑定 | 存量契约迁移，加分页会改变响应形状，违背「逐条形状一致」目标。登记为已知技术债；后续若引入，须整批统一演进 |
| Update 动词与 mask | AIP-134 `PATCH` + `update_mask` | 沿用存量动词（多为 PUT/POST），不引入 FieldMask | 同上，棕地迁移保契约优先。登记为已知技术债 |
| 未实现端点暴露 | AIP 倾向不暴露不存在的能力 | 501 路由照常声明（D2） | 契约显式化优于隐式 404，且 present gateway 面不注册这些 service |
| URI 资源名层级 | AIP-122/123 资源名 + 嵌套 `{parent=...}` | 扁平 `/v1/xxx/{id}` | 与 A 类 12 域保持一致，项目级约定优先 |
| 错误模型 | AIP-193 `google.rpc.Status` + 标准 code | 自定义 reason + `web.ErrorResponse` | 全局闸门已成型，改动成本高且无消费方诉求 |
| RPC 响应类型命名 | buf lint `RPC_RESPONSE_STANDARD_NAME`（AIP-133/134） | A 类 4 处不合规命名，整条规则加入 `buf.yaml` `lint.except` | 存量已上线，改名牵动生成物 + handler + e2e；独立重构项。B 类新 proto 不受豁免，仍须遵守 |

> 上述偏离均**不需改代码**，但不可在评审中被当作遗漏。新增 proto 时若某 List 恰好本就有分页语义，
> 可顺势按 AIP-132 补齐，不必强行统一。

### 6.5.3 门禁补齐（本次落地）

`api/buf.yaml` 已声明 `lint.use: STANDARD`（含 `except`）与 `breaking.use: FILE`（含 `except`），
但 gate 与 CI 此前**只生成不校验**，规则空转。本次接入：

- **本地** `gate.yml`：从仓库根运行（gate task 在 `backend/` 下执行，先 `cd ..`），
  `buf lint backend/api` + `buf breaking backend/api --against ".git#branch=origin/main,subdir=backend/api"`。
- **CI** `.github/workflows/backend.yml`：新增 `buf-contract` 作业，pull_request 触发，
  `fetch-depth: 0`，不设 `working-directory`（须自仓库根运行），
  同款两条命令，`--against` 基准换 `origin/${{ github.base_ref }}`。
- buf 版本 pin `v1.72.0`，用 `go run github.com/bufbuild/buf/cmd/buf@v1.72.0`（不接第三方 setup action）。
- **必须从仓库根运行**：buf 的 `.git` 输入解析 cwd 下的 `.git`；子目录写法依据 buf 官方 CI 文档
  —— `buf <cmd> <dir>` + `--against "...#branch=<base>,subdir=<dir>"`，`subdir` 相对仓库根。
  实测在 `backend/api` 下直接跑 `breaking --against .git#...` 会报 `.git does not appear to be a git repository`。
- **lint 例外登记**：`api/buf.yaml` 的 `lint.except` 新增 `RPC_RESPONSE_STANDARD_NAME`——
  A 类存量 4 处响应类型名不合规（`ListRouteResponse` / `ListPermissionCodeResponse` /
  `InitialContextResponse` / `RedisCacheMonitorInfo`），改名牵动 proto + 生成物 + handler + e2e，
  属独立重构。因 `disallow_comment_ignores: true` 无法逐行豁免，故整条 except 并在 yaml 注释中登记；
  B 类新 proto 仍须手工遵守响应命名规范。
- 2026-11-26 实测：上述两条命令在干净工作树上 lint/breaking 均 exit 0。

## 7. 风险登记册

| 风险 | 触发 | 缓解 |
|---|---|---|
| JSON 契约漂移（时间戳形状 / gin.H key 丢失） | D5 类型选错 | 每批 e2e 加 JSON 形状断言；D5 已定 `Timestamp` + `uint32 count`，按此写 proto |
| 403 回归 | D7 object 名漂移 | 每批核对 alias 表 + seed 策略行；e2e 覆盖 viewer/admin 双角色 |
| 公开路由被误挂 authn | 单 service 混挂 | D1 拆 service 强制分离；e2e 断言公开端点无需 token |
| auth logout 行为变化 | 统一用 AuthedGroup | D1 新增 `AuthnGroup`；显式决策 audit 是否加 |
| 501 语义丢失 | proto 漏声明 | service 返回 `berrors.Unimplemented`，e2e 断言 501 + reason |
| SSE 回归 | 误改 `bootstrap/sse.go` | 批次 4 只改 REST handler，SSE 文件列入 diff 黑名单 |
| CI `no such table` 偶发 | 已知 SQLite 内存库竞态（遗留项，非本方案引入） | 重跑；不在本方案范围内 |
| buf lint 新 proto 违规 | B 类新增 RPC 响应类型命名不合规 | `buf.yaml` 的 `RPC_RESPONSE_STANDARD_NAME` 豁免是**存量 A 类专用**，B 类必须遵守；gate/CI 均会拦截 |

## 8. 完成判据

- 8 域 `*.bind.gen.go` / `routes/*.gen.go` 全部由 `gen domain` 产出，`Register*` 手写路由函数归零。
- `gate` 全绿（build / vet / test / lint / race / vuln / gen check / convention check）。
- 94 条路由逐条 e2e 通过，状态码与 JSON 形状与迁移前一致（D5 决策允许的差异除外）。
- `docs/设计文档.md` §1.x 的 A/B 类表述改为「全部注解驱动」，删除 B 类双轨段落。

## 9. 批次 1 开工核查（2026-11-26）

> 核查范围：dashboard + permgroup（11 条）的当前代码、门禁与策略表。
>
> **2026-11-26 更新：批次 1 已落地**（本轮从核查转入实施）。新增
> `api/protos/dashboard/v1/dashboard.proto`（4 rpc）与
> `api/protos/permgroup/v1/permgroup.proto`（2 service / 7 rpc），appspec 去掉
> `httpOnly` 改注解驱动，手写 `RegisterDashboard` / `RegisterPermGroup` 归零，
> 路由表与绑定由 `gen domain` 产出。§9.2 的 6 项 checklist 全部落实（详见
> §9.4）。下方 9.1–9.3 保留为开工时的基线快照。

### 9.1 基线（已实测）

| 项 | 现状 |
|---|---|
| 工作区 | `bald-admin` 干净，`main` 与 `origin/main` 同步 |
| appspec | 两域仍 `httpOnly: true`、无 `protoPackage`/`service`，`deps` 完整（dashboard 5 条 / permgroup 4 条） |
| proto | `api/protos/` 下无 dashboard / permgroup 目录 |
| 手写路由 | `handler/gin/dashboard.go` 4 条、`permgroup.go` 7 条；两域 `domains/*/domain.go` 走 `RegisterDashboard` / `RegisterPermGroup` |
| e2e 挂载点 | 3 处：`t_w3_4_dashboard_e2e_test.go:61`、`t_w4_1_permgroup_e2e_test.go:46`、`auth_middleware_e2e_test.go:265` |
| 门禁基线 | `gen app --check` 15 files clean、`gen domain --check` 47 files clean；第一批相关 e2e（`TestWave3_4|TestWave4_1`）通过；`buf lint backend/api` 通过（需 `GOPROXY=https://goproxy.cn,direct`，默认代理 Bad Gateway） |

**结论：无硬阻塞，可以开工。**

### 9.2 开工前必须落进实施 checklist 的 6 项

1. **proto 目录口径**：方案 §1.1/§4 写的是 `protos/<域>/v1/<域>.proto`，但 A 类存量是聚合目录（`protos/dict/v1/language.proto`、`protos/identity/v1/org_unit.proto`）。本批按新域名建 `protos/dashboard/v1/dashboard.proto`、`protos/permgroup/v1/permgroup.proto` 即可；同时在方案里把目录口径写清「新域按域名建目录，存量聚合目录不改」，避免后来者照抄错目录。
2. **authz 运行时真相源不是生成物**：运行时消费的是 `internal/bootstrap/bootstrap.go` 内的 `policies`（object/action）与 `grpcObjectAliases`；生成的 `authz/alias.gen.go` 和 `internal/bootstrap/seed/policies.go:Rows` 全仓无消费点。第一批必须核对 `dashboard`、`permission-groups`、`policy-evaluation-logs` 三组行，并提前给 `grpcObjectAliases` 补 `permissiongroup → permission-groups`、`policyevaluationlog → policy-evaluation-logs`（对标 `adminportal` 的「未注册 gRPC 也先入表」先例），否则将来注册 gRPC 即 403。D7 的核对清单应同时点名这两处运行时表。
3. **不变量测试口径**：`t_w1_7_object_naming_invariant_test.go` 只枚举「已注册 gRPC service」，本批不注册 gRPC 因而不会自动拦住新 service 的命名漂移。建议把枚举扩到「全部 proto service」（或本批手工补断言），否则 D7 闸门对新域是空的。
4. **DTO 形状两处特殊**：dashboard `GET /login-trend` 的 `?days=` 要声明为 proto 普通字段并保留「<=0 回落 7」语义；permgroup `CreateGroup` 现用匿名结构体内嵌 `pgbiz.Group`，需提升为显式 `CreatePermissionGroupRequest`。**实施定稿**：request/response 的 Group 字段一律**平铺**（code + name + path + module + parent_id + status + sort_order + remark + children），不用嵌套 `group` 字段——迁移前匿名内嵌使 body 顶层即 Group 各字段，平铺才能保住 §8「JSON 形状逐字一致」；protobuf 无内嵌语法，故逐字段展开，service 侧用 `reqGroup`/`updateGroup` 还原 DTO。
5. **D5 时间戳落点**：本批只有 `EvalLog.CreatedAt int64` 受 `Timestamp` 决策影响；前端未发现对应消费点，e2e `TestWave4_1_EvalLogRead` 需按 RFC3339 形状断言。dashboard 四个 DTO 全是计数/字符串，无形状变更。
6. **门禁注释同步**：`backend/gate.yml:66` 仍写「REST 面手写（设计文档链路 A）」，本批落地后应改成「A 类 + 批次 1 注解驱动，剩余 B 类手写」，否则门禁文件与事实脱节。

### 9.3 回滚边界

每批一笔 commit；回滚前确认 `appspec.json`、`api/protos/`、生成的 `*.bind.gen.go` / `routes/*.gen.go` / `convert/*.gen.go` / `alias.gen.go`、`bootstrap.go` 策略行、`gate.yml` 注释与 3 处 e2e 挂载点都在同一笔内，避免只回业务 handler 造成生成物漂移。

### 9.4 批次 1 落地记录（2026-11-26）

**新增文件**（proto + 生成物）：

| 类别 | dashboard | permgroup |
|---|---|---|
| proto | `api/protos/dashboard/v1/dashboard.proto`（1 service / 4 rpc） | `api/protos/permgroup/v1/permgroup.proto`（2 service / 7 rpc） |
| PB 生成物 | `api/gen/go/dashboard/v1/*.pb.go{,.gw.go,_grpc.pb.go}` | `api/gen/go/permgroup/v1/*`（同构） |
| bind/routes | `handler/gin/dashboard.bind.gen.go`、`routes/dashboard.gen.go` | `handler/gin/permgroup.bind.gen.go`、`routes/permgroup.gen.go` |
| convert 动作表 | `convert/dashboard.gen.go`（DashboardActions） | `convert/permgroup.gen.go`（PermgroupActions） |
| 手写投影 | `convert/dashboard.go`（Overview/TrendPoint/DistributionItem） | `convert/permgroup.go`（Group 递归 / EvalLog 时间戳） |

**改造文件**：`appspec.json`（两域去 `httpOnly`、加 protoPackage + service/services，不加 grpcBizPackage）、`appspec.manifest.json`、`domains.manifest.json`、`authz/alias.gen.go`（gen 自动加 2 条 alias + 2 张动作表）、`bootstrap.go`（grpcObjectAliases 补 2 条）、`handler/gin/{dashboard,permgroup}.go`（Register* → service 实现）、`domains/{dashboardd,permgroupd}/domain.go`（AuthedGroup + Bind* + RouteTable）、3 处 e2e 挂载点、`t_w1_7` 不变量测试（枚举扩到全部 proto service）、`gate.yml` 注释。

**关键决策（相对 §9.2 基线的偏离与理由）**：

1. **平铺而非包裹**：dashboard `GetOverviewResponse` 四字段平铺、permgroup create/get response 平铺 Group 字段。原因是迁移前这些端点是 `c.JSON(200, res)` 顶层直出，包裹会引入 `{"overview":{...}}` 一层、违反 §8 形状判据。e2e 加顶层字段断言锁住。
2. **permgroup 请求平铺**：`CreatePermissionGroupRequest` / `UpdatePermissionGroupRequest` 逐字段展开 Group（无嵌套 `group`），service 用 `reqGroup` / `updateGroup` 还原；Create 保留 201（`response_status` 注解）。
3. **错误 reason 保形**：`mapPGErr` 保留 `permission-group/{not_found,conflict,invalid_request}` 三种 reason（与迁移前 `writePGErr` 逐字一致），不污染全局 `mapBizErr`（D6）。
4. **EvalLog.CreatedAt**：UnixNano → `google.protobuf.Timestamp`（`time.Unix(0, ns)` 还原），输出 RFC3339；e2e 由"unmarshal 到 int64 + 吞错"改为显式 RFC3339 断言（D5 唯一允许的 JSON 形状差异）。
5. **buf 插件版本**：`protoc-gen-go` v1.36.12 / `protoc-gen-go-grpc` v1.5.1 / `protoc-gen-grpc-gateway` v2.30.0 与存量一致；生成后回退存量 24 个 grpc/gw 漂移文件，只保留新增两域生成物，保证单批 diff 干净可回滚。

**验证（2026-11-26 实测全绿）**：

- `go build ./...` / `go vet ./...` / `go test ./...`（全仓 16 包）通过；
- `gen app --check`（15 files in sync）与 `gen domain --check`（53 files in sync，原 47 + 新增 6）通过；
- `convention check --fail-on-findings`：0 findings（14/205 规则覆盖）；
- `buf lint backend/api` 与 `buf breaking backend/api --against origin/main` 通过（需 `GOPROXY=https://goproxy.cn,direct`）；
- `TestWave3_4|TestWave4_1|TestObjectNamingInvariant` 及全量 e2e 通过；`go test -race` 第一批相关用例通过；
- `git diff --check` 干净。

**回归修复记录**：`auth_middleware_e2e_test.go` 的 `TestAuthzChain_EvalLogsRecorded` 原把 `created_at` unmarshal 到 `pgbiz.EvalLog.CreatedAt int64`，D5 改 RFC3339 后报
`json: cannot unmarshal string into Go struct field .items.0.created_at of type int64`；已改为只接收 `id` 的中间结构（该用例只断言日志存在与 id 命中）。`TestWave4_1_EvalLogRead` 同类问题改为显式 RFC3339 断言。

### 9.5 批次 2 落地记录（2026-11-26）：plan + task（25 条）

**新增**：`protos/plan/v1/plan.proto`（3 service / 14 rpc：Plan 5 + PlanModule 5 + PlanQuota 4）、`protos/task/v1/task.proto`（1 service / 11 rpc）+ 对应 pb.go/gw.go/bind.gen.go/routes.gen.go/convert.gen.go；手写 `convert/{plan,task}.go` 投影。

**改造**：appspec 两域去 httpOnly（plan 3 service、task 1 service）；`domains/{pland,taskd}/domain.go` 用 AuthedGroup + Bind*（plan 3 个 / task 1 个）+ RouteTable，taskd 的 `wired`/SetScheduler 注入不变；3 处 e2e 挂载点（`t_w4_2_plan`、`t_w2_3_task`、`t_w2_5_message` 内的 task）；bootstrap + 不变量测试补 4 条别名（plan→plans、planmodule→plan-modules、planquota→plan-quotas、task→tasks）。

**关键决策**：
- query `plan_id` 声明为 proto 普通字段（不进 path 注解），BindProtoRequest 从 query 取（D8）。
- count/started/restarted 的 `int64`/`int` → `uint32`（count 类量级小，A 类约定）。
- `quota_value` 保 `uint64`（D5 容量型不缩窄）：protojson 按规范输出字符串 `"500"`，e2e 由 unmarshal 到 uint64（静默失败得 0）改为 string 断言——D5 允许的第四类形状差异（前三为时间戳）。
- Task.CreatedAt 是 Unix 秒（`m.CreatedAt.Unix()`），转 Timestamp 用 `time.Unix(ns, 0)`。
- `mapPlanErr`/`mapTaskErr` 保 reason；ErrNoScheduler→503 映射放进 mapTaskErr。

**验证**：全量 build/vet/test/e2e/race、gen app 15 / gen domain 59 files、convention 0 findings、buf lint+breaking 全绿。

### 9.6 批次 3 落地记录（2026-11-26）：identity + mfa（26 条）

**新增**：`protos/identity/v1/identity.proto`（4 service / 15 rpc）、`protos/mfa/v1/mfa.proto`（2 service / 11 rpc）+ 全套生成物；手写 `convert/{identity,mfa}.go`。identity.proto 落在已有聚合目录 `protos/identity/v1/`（与 org_unit.proto 同 package/go_package，gen domain 按 service 精确匹配不冲突，与 dict/language 先例一致）。

**改造**：appspec 两域去 httpOnly（identity 4 service、mfa 2 service）；`domains/{identityd,mfad}/domain.go`：公开 service（IdentityPublicService verify / MFAPublicService challenge.verify）挂裸 e（迁移前 `e.POST` 无中间件），其余挂 AuthedGroup；2 处 e2e 挂载点；bootstrap + 不变量测试补 4 条别名（credential、identitypublic、loginpolicy、mfapublic）。

**关键决策**：
- **公开路由拆分（D1）是结构性难点**：gen domain 的 Bind* 按 service 粒度挂单一 IRouter，无法对单条路由摘中间件，故公开 verify/challenge.verify 拆独立 service 挂裸 e。此项登记为框架能力缺口传导到 API 契约——长期正解是 `auth_policy` option（见 D1 注），不在本方案内。
- **501 照常声明（D2）**：mfa 4 条（StartChallenge/GenerateBackupCodes/双 backup-codes）+ identity 2 条（BindContact/VerifyContact）保留 RPC，service 返回 `berrors.Unimplemented` → 501。双 backup-codes 拆 `ListBackupCodes`(GET) + `CreateBackupCodes`(POST)。
- **proto3 bool 保 presence**：迁移前 `gin.H{"valid": bool}` / 无 omitempty 的 bool DTO 恒显式输出，protojson 默认省略 false。把 `VerifyCredentialResponse.valid`、`Status.enabled`、`EnrolledMethod.enabled`、`VerifyChallengeResponse.success`、`ConfirmEnrollResponse.success`、`GetStatusResponse.enabled` 改为 `optional bool`，service/convert 用 `proto.Bool()` 赋值（A 类 dict.proto numeric 先例）。e2e 错误密码 `valid=false` 因而保形。
- 时间戳（credential/policy/mfa 的 created_at/last_used_at/expires_at）均 Unix 秒，转 Timestamp。
- `mapIdentityErr`/`mapMFAErr` 保 reason（含 mfa 6 种错误分支）。

**验证**：全量 build/vet/test/e2e/race、gen app 15 / gen domain 65 files、convention 0 findings、buf lint+breaking 全绿。

### 9.7 批次 4 落地记录（2026-11-26）：message + auth（32 条）

**新增**：`protos/message/v1/message.proto`（4 service / 20 rpc）、`protos/auth/v1/auth.proto`（3 service / 12 rpc）+ 全套生成物；手写 `convert/{message,auth}.go`。

**改造**：appspec 两域去 httpOnly；`domains/{messaged,authd}/domain.go`：message 4 service 挂 AuthedGroup（messaged 的 `wired`/SSE SetPublisher 注入不变）；auth 三 service 分挂——公开 6 路由挂新建 `ClientInfoGroup(e)`、logout 挂新建 `AuthnGroup(e, a)`、token+whoami 挂 AuthedGroup（authd 是手写 Domain 非 StandardDomain，在返回结构上补 `dom.RouteTable = routes.Auth`）；2 处 e2e 挂载点（`corefaces_test.go` 的 auth + `t_w2_5_message`）；bootstrap + 不变量测试补 9 条别名。

**关键决策**：
- **D4 ClientIP/UA 桥接**：迁移前 login handler 用 `c.ClientIP()`/`UserAgent()` 强制覆盖 body；service 拿不到 gin.Context。在 `internal/security/audit` 加公开 `ClientInfoFromContext`（与私有 WithClientInfo 配对），新增 `ClientInfoGroup` 中间件把 IP/UA 注入 ctx，service 读取后填入 biz.Credential——「服务端强制覆盖、不信 body」语义不变。
- **logout 不挂 audit/authz（D1 二选一决策）**：迁移前 logout 在 `e.Group("/v1")` 内只 Use(authnMiddleware)，显式跳 authzMW，且 auth 域无 auditMiddleware（登录链路自己写审计）。选「保形」：`AuthnGroup` 只挂 authn，不无声新增 audit/authz 行为。
- **blocked_until 保 uint32（D5 表格）**：截止点量级小，用 `optional uint32` 保 presence（迁移前零值不输出）；expires_at 按 D5 改 Timestamp（RFC3339）。
- **optional bool 保形续用**：VerifyCaptchaResponse.valid / ValidateTokenResponse.valid / Category.enabled / SendResult.broadcast。
- **SSE 零改动**：只改 REST handler，`bootstrap/sse.go` 与 `SetPublisher` 链路列为 diff 黑名单，未触碰。
- **authpublic 别名**：gen 产出 `authpublic→login`（按首条路由 /v1/login 推导），但策略世界无 `login` object；运行时真相源 bootstrap 与不变量测试均写 `authpublic→auth`（公开服务不挂 authz，映射仅为将来 gRPC 预留）。gen 产物 alias.gen.go 保留原样（有 gen check 校验），全仓无消费者。
- **错误 reason 保形**：mapLoginErr（401/429/503）、mapRegisterErr（400/409）、mapTokenErr（503/400）、mapMsgErr（404/409/400）逐字对齐迁移前。

**e2e 适配（D5 形状差异波及）**：
- login helper 原用 `json.Marshal(authbiz.Credential{...})`——该结构无 json tag，序列化为大写键 `{"Username":...}`；迁移前 gin 大小写不敏感能绑，protojson 严格 snake_case 丢弃 → 401。改为发小写键 map（与真实前端一致）。
- login 响应 `expires_at` 由 Unix 秒数字改 RFC3339 字符串，`authbiz.TokenPair` unmarshal 失败，login helper 改只取 access_token 的中间结构。

**验证**：全量 build/vet/test（17 包）/e2e/race、gen app 15 / gen domain 71 files（原 47 + 8 域 × 3）、convention 0 findings、buf lint+breaking 全绿。

### 9.8 全批收尾状态

8 域 94 条路由全部注解驱动；appspec 域清单 `httpOnly` 归零；手写 `Register*` 路由（8 域）归零；`gen domain --check` 71 files in sync；`gate.yml` REST 面注释同步为「A 类 12 域 + B 类 8 域全部注解驱动」。

**提交状态（2026-11-26）**：已提交 `779db65 feat(backend): B 类 8 域 94 条路由迁移到 proto 注解驱动`（99 files，+33546/-1570），已推送 `origin/main`，工作区干净。

**回滚粒度**：四批共享 `appspec.json`、`appspec.manifest.json`、`domains.manifest.json`、`bootstrap.go` 别名表、`t_w1_7` 不变量测试与 `gate.yml` 注释，拆笔会让中间提交过不了 gen check 与不变量门禁，故作为**单一回滚单元**提交——`git revert 779db65` 即回到 A 类 12 域状态。
