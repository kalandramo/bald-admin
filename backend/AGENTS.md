# AGENTS.md

本仓库用 bald（github.com/kalandramo/bald）做声明式装配。**写代码前先查规范**：

```bash
bald convention overview        # 先看有哪些规范卡
bald convention get <卡id>      # 取卡全文（MCP 工具：bald_convention_get）
```

## 最小强制集

- **复用优先**：落笔前先查 bald 能力面（pkg/、contrib/、各能力 module），已有的一律复用；
  不复制、不 vendor bald 代码，始终 Go module 依赖引入。
- **装配声明化**：改装配先改 appspec.json，再 `bald gen app --adopt` 重新生成；
  owned 生成物（DO NOT EDIT）禁止手改，业务只写填充点；差异用 `--check` 拦截。
- **REST 面注解驱动（已迁移）**：全部 20 域（含原 B 类 8 域）的 REST 路由/
  绑定/编解码由 `gen domain` 从 google.api.http 注解派生（`Bind*`/`RouteTable`
  owned 生成物），手写 handler 只剩 service 实现（校验 + biz + 响应构造）。
  挂载范式：域声明包 `hgin.AuthedGroup(e, "", authn, authz)` + `Bind<短名>(g,
  svc, hgin.PBJSONOpts()...)` + `dom.RouteTable = routes.<短名>`；校验/错误映射
  用 pb.go 的 validateMsg/mapBizErr（与 gRPC 面同闸门）；创建类 201 在 proto
  声明 `(.bald.rest.v1.response_status)`。file 域的上传（multipart）/下载
  （字节流）是手写逃生口（file.go MountSpecialRoutes）。改 proto 注解后须重跑
  `cd api && buf generate --template buf.openapi.gen.yaml` 并重跑前端
  `pnpm api:gen`——assets/openapi.yaml 新鲜度由 `task -t gate.yml openapi` 强制。
- **gRPC 面防漂移**：handler 都嵌入 `Unimplemented<T>Server`，proto 新增/改签名会被
  静默吸收（运行时才 Unimplemented）。声明了 `grpcBizPackage` 的域**默认**产
  `*.grpc_contract.gen.go`（逐 RPC 方法集 + `var _` 断言），proto 漂移即编译失败；
  改了 proto 就重跑生成，别手改该文件（owned）。
- **装配纪律**：装配知识走 appkit 段驱动 Provider 契约，不进业务目录；
  配置取值只有 bconf 契约一条通道，未实现配置段 fail-fast。
- **错误与日志**：错误统一 berrors（边界转换 grpcerr/httperr）；日志走 log/bslog，
  英文、KV 结构化、脱敏，错误 key 固定用 "error"。
- **存储范式（新代码）**：列表优先 `store.ListWithPaging`（分页 + total 一步到位），
  不新写 `store.List` + 手工计数的组合；写路径**不手工赋值 `TenantID`**——框架
  `injectWriteTenant` 无条件覆写，业务手工写属冗余且与范式漂移（旧代码逐步收敛，不批量改）。
- **提交**：Conventional Commits `<type>(<scope>): <subject>`——type 只能用
  `feat/fix/docs/chore/refactor/test/build/ci`，scope 填模块/包名（不可省），
  subject 中文现在时；发布走 `bald release`，不手工打 tag。
- **门禁**：提交前 `bald convention check --fail-on-findings`，通过后再人工 review。

## 何时查哪张卡

| 任务 | 取卡 |
|---|---|
| 写业务域 / 改装配 / 改生成物 | `bald convention get codegen`，再取 `judgments` |
| 接中间件 / 找能力包 | `bald convention get catalog`，再取 `reuse` |
| 提交 / 发布 | `bald convention get commit`，再取 `gates` |

check 只覆盖可确定性判断的规则：它通过不代表代码一定符合规范，代码评审不可替代。
