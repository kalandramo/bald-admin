// orval：从后端生成的 OpenAPI 契约生成前端契约层。
//
// 单一真相源在 proto 注解上，链路与 Vue 侧同源：
//   backend/api/protos/*.proto → buf generate → backend/internal/apiserver/assets/openapi.yaml
//   （入库 + //go:embed，运行期亦有 GET /openapi.yaml 端点）→ orval → 本目录
//
// 两个 output，各管一件事，缺一不可：
//
//   1) react-query：URL、方法、请求/响应类型、hooks 全由契约生成——页面因此
//      不需要手写路径、DTO 或枚举字面量（声明 D2）。
//   2) zod：同一份契约的运行时 schema。设计文档 FR-8 要求「后端响应进入领域层
//      前必须经运行时校验，不符即报接口与契约不符」，纯类型只有编译期保障。
//      调用方在 select / onSuccess 里 parse 生成物。
//
// 传输由 shared/api/orval-mutator.ts 承担（token、超时、错误归一），与手写契约层
// 的存量调用点共用 shared/api/http.ts 的同一份实现——错误体形状只有一份。
//
// 生成物禁止手改：clean: true 每次全量重生成。
import { defineConfig } from "orval"

// 先只生成已迁移到 React 的域，随迁移逐域扩。新增域时把 tag 加进来并重跑
// `pnpm api:gen`；漏加会让该域「没有生成物可用」，而不是产出第二套手写契约。
const INPUT = {
  target: "../backend/internal/apiserver/assets/openapi.yaml",
  filters: {
    tags: [
      "UserService",
      "MenuService",
      "LanguageService",
      "DictTypeService",
      "DictEntryService",
      "TaskService",
      "OrgUnitService",
      "PositionService",
      "TenantService",
      "SecretService",
      "InboxService"
    ]
  }
}

export default defineConfig({
  // 生成请求 hooks（URL/方法/参数/类型）。页面因此不手写路径与 DTO。
  baldAdminHooks: {
    input: INPUT,
    output: {
      mode: "tags",
      client: "react-query",
      httpClient: "fetch",
      target: "./src/api/generated/hooks",
      schemas: "./src/api/generated/model",
      clean: true,
      override: {
        mutator: {
          path: "./src/shared/api/orval-mutator.ts",
          name: "orvalFetch"
        },
        useNamedParameters: true,
        query: {
          useQuery: true,
          useMutation: true,
          signal: true
        }
      }
    }
  },
  // 生成同一份契约的 zod schema（运行时校验，FR-8）。
  baldAdminZod: {
    input: INPUT,
    output: {
      mode: "tags",
      client: "zod",
      target: "./src/api/generated/zod",
      schemas: "./src/api/generated/zod-model",
      fileExtension: ".zod.ts",
      clean: true,
      override: {
        // zod v4：orval 默认按 v3 生成（`.datetime()`、`z.record()` 单参等）。
        useZodV4: true
      }
    }
  }
})
