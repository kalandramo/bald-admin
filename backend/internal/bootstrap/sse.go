// sse.go —— SSE 传输轴装配 + message 域推送接线。
//
// ## 装配路径：server.sse 段经 ssecontract.AppProvider
//
// sseServerProvider 把 ssecontract.AppProvider 声明进 Provider 清单：段存在
// 即装配、缺失即跳过（「不启用」= 移除 sse 段）。授权钩子与推送回调是**函数
// 注入**而非契约字段，故经 WithServerOptions / WithAfterBuild 接入：
//   - 授权钩子闭包在**请求期**读 authnGetter——装配期 authenticator 尚为 nil，
//     延迟求值保证钩子取到最新实例；
//   - AfterBuild 在 server 构造后经 messaged.Biz() 迟到读取域 Wire 产物，
//     nil（未 Wire）即跳过接线。
//
// ## 接线形态
//
// 三处对接：授权钩子（`WithAuthorizeFunc`，函数注入）、自动建流与断线补发
// （契约 `server.sse.auto_stream` / `auto_replay` 段字段，非代码硬编）、推送发布
// （`biz.SetPublisher`）。
//
// ## 为什么不写进 AppSpec 的 bootstrap.server.sse
//
// 本面对部署是**可选**的：owned 的 `configs/bald-admin.yaml` 只投影 `app.name`，
// SSE 段住在 `bald-admin.yaml.example` 里且整段注释——缺省即不启用。把它声明进
// `appspec.json` 的 `bootstrap.server.sse` 会让段被投影进 owned 配置，于是每个
// 部署都常开一个 `:8090/events` 监听：那是行为变更而不是重构。授权钩子与推流
// 接线又是**函数注入**、AppSpec 表达不了（判据 J8：契约不超承诺），故接线有意
// 手写在本文件。
//
// **与生成器的关系**（cli ≥ v0.21.0）：声明进 AppSpec 后 `bald gen app` 会在
// `assemble.gen.go` 里追加裸 `ssecontract.AppProvider()`，落点在 `customOptions`
// 之前；本文件的装饰 Provider 经 `customOptions` → `appOptionsCore` 追加在末尾。
// 同段单值字段末者胜，落选那条既不进计划也不构造——故两条并存时**本文件胜出**，
// 不会起两台服务器。
//
// 结论：本面只保留一处接线真源。不要既写进 AppSpec 又留这里的
// `sseServerProvider`；真要「默认常开且无需装饰」才走 AppSpec，并删掉本文件的
// Provider（改 `appspec.json` 后须 `gen app --adopt`，否则 CI 的
// `gen app --check` 会先报漂移）。
package bootstrap

import (
	"context"
	stdjson "encoding/json"
	"net/http"

	"github.com/kalandramo/bald/encoding"
	baldjson "github.com/kalandramo/bald/encoding/json"
	"github.com/kalandramo/bald/log"
	"github.com/kalandramo/bald/pkg/appkit/api"
	"github.com/kalandramo/bald/pkg/authn"
	"github.com/kalandramo/bald/transport"
	baldsse "github.com/kalandramo/bald/transport/sse"
	ssecontract "github.com/kalandramo/bald/transport/sse/contract"

	msgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/message"
	messaged "github.com/kalandramo/bald-admin/internal/apiserver/domains/messaged"
)

// ensureJSONCodec 确保 json codec 已注册（SSE 的 PublishData* 依赖它）。
//
// **与 asynq 同族约束**（已踩过）：bald 的 `encoding` 是全局注册表，
// `NewServer` 内 `GetCodec("json")` 在未注册时返回 nil 且**不报错**，
// 直到 `PublishData*` 才返回
// `sse: codec is nil (nothing registered); register one via encoding.MustRegister`。
//
// **注意 `MustRegister` 不幂等**——对已注册的 name 会 **panic**
// （`bald/encoding@v0.1.0/encoding.go:42-44`）。asynq.go 已注册 json，
// 故此处先 `GetCodec` 探测再决定是否注册（**幂等包装**）。
// 此约束由本次端到端启动实测捕获（首次实现直接 init+MustRegister → panic）。
func ensureJSONCodec() {
	if encoding.GetCodec("json") == nil {
		encoding.MustRegister(baldjson.New())
	}
}

// sseServerProvider 构造 SSE 的段驱动 Provider（server.sse 段，经
// ssecontract.AppProvider 声明进 MustServe 的 Provider 清单）。
// 段缺失即被引擎跳过——「不启用」= 移除 sse 段。
//
// message biz 接线：AfterBuild 回调（SSE server
// 构建时点，迟后阶段）经 messaged.Biz() 迟到读取域 Wire 产物；nil（未 Wire）
// 即跳过接线（SSE 无订阅推送不影响落库收件，降级语义不变）。
func sseServerProvider(authnGetter func() authn.Authenticator) api.Provider {
	return ssecontract.AppProvider(
		ssecontract.WithServerOptions(sseServerOptionsDeferred(authnGetter)...),
		ssecontract.WithAfterBuild(func(_ context.Context, srv *baldsse.Server) error {
			if b := messaged.Biz(); b != nil {
				wireMessageSSE(srv, b)
			}
			return nil
		}),
	)
}

// sseServerOptionsDeferred 延迟求值版：授权钩子闭包在**请求期**读 authnGetter，
// 故即便 provider 构造早于 authenticator 赋值，钩子仍取到最新实例。
//
// 用延迟而非 provider 构造期取值的理由：WithServerOptions 在构造 provider 时
// 即求值（sseServerOptions(authn) 会立刻展开），而此处调用点在 newApp 构造期，
// authenticator 尚为 nil。包一层闭包把取值推迟到请求发生。
//
// auto_stream / auto_replay **不在此硬编**：二者已是契约 server.sse 段字段
// （optional bool，presence 语义），由 ssecontract 在构造期映射。业务 Option 追加
// 在契约字段**之后**（可覆盖契约值），若仍在此写死 true 会把契约表达的值盖掉——
// 故只留授权钩子这类契约表达不了的函数注入。启用 SSE 的配置须显式写
// `auto_stream: true`（实现默认 false，未知流首连会 500），见 yaml.example。
func sseServerOptionsDeferred(authnGetter func() authn.Authenticator) []baldsse.Option {
	ensureJSONCodec()
	return []baldsse.Option{
		// 授权钩子：校验 token 且**绑定 stream 到 token 所属用户**
		// （防跨用户订阅）。
		baldsse.WithAuthorizeFunc(func(r *http.Request, token string) error {
			return sseAuthorize(authnGetter())(r, token)
		}),
	}
}

// sseAuthorize 返回 SSE 订阅授权钩子。
//
// 签名已核实：`func(*http.Request, string) error`（`bald/transport/sse/auth.go:19`）。
//
// **核心安全语义**：
//  1. 校验 token（含过期）——无效 → 401；
//  2. token 的 Subject 必须与 stream 参数**一致**——否则 403。
//     这防止用户 A 订阅用户 B 的消息流（越权窃听）。
//
// 返回 `sse.ErrForbidden` 产生 403，其他 error 产生 401（框架契约，见 auth.go:18）。
func sseAuthorize(authenticator authn.Authenticator) baldsse.AuthorizeFunc {
	return func(r *http.Request, token string) error {
		// 1) token 必须存在且有效。
		if token == "" {
			return errSSEUnauthorized("missing token")
		}
		claims, err := authenticator.AuthenticateToken(token)
		if err != nil {
			return errSSEUnauthorized("invalid token: " + err.Error())
		}

		// 2) stream 参数必须与 token 主体一致（防跨用户订阅）。
		streamID := r.URL.Query().Get("stream")
		if streamID == "" {
			return errSSEUnauthorized("missing stream parameter")
		}
		if streamID != claims.Subject {
			// 记录 mismatch 并拒绝。
			log.Warn(context.Background(), "sse stream user mismatch",
				"token_subject", claims.Subject, "stream", streamID)
			return baldsse.ErrForbidden
		}
		return nil
	}
}

// errSSEUnauthorized 返回一个非 Forbidden 的 error（框架映射为 401）。
type sseUnauthorizedError struct{ msg string }

func (e sseUnauthorizedError) Error() string { return e.msg }

func errSSEUnauthorized(msg string) error { return sseUnauthorizedError{msg: msg} }

// ---- message 域 → SSE 的适配器----

// sseMessagePublisher 把 message 域的 `Publisher` 接口适配到 `*sse.Server`。
//
// 解耦方向：message biz 只依赖窄接口（`TryPublish(streamID, eventName, payload)`），
// 不 import `bald/transport/sse`。
type sseMessagePublisher struct {
	srv *baldsse.Server
}

// TryPublish 实现 msgbiz.Publisher。
//
// **用 TryPublish 而非 Publish**：非阻塞——无在线订阅者时立即返回 false，
// 不拖慢消息发送方（流不存在或缓冲已满时立即跳过，避免慢客户端阻塞发送方）。
func (p sseMessagePublisher) TryPublish(streamID, eventName string, payload any) bool {
	ok := p.srv.TryPublish(context.Background(), baldsse.StreamID(streamID),
		&baldsse.Event{
			Data:  mustJSON(payload),
			Event: []byte(eventName),
		})
	if !ok {
		// 无在线连接属正常情况（用户不在线），仅 Debug。
		log.Debug(context.Background(), "sse publish skipped (no subscriber)",
			"stream", streamID, "event", eventName)
	}
	return ok
}

// mustJSON 把 payload 序列化为 SSE 的 data 字段。
//
// 用标准库 `encoding/json` 而非 bald 的 codec：`Publish`/`TryPublish`
// 接受现成 `*Event`，不经 codec（`PublishData*` 才经 codec）。
// 此处自行序列化是为了走 TryPublish 的非阻塞语义（见上）。
func mustJSON(v any) []byte {
	b, err := stdjson.Marshal(v)
	if err != nil {
		return []byte(`{"error":"marshal failed"}`)
	}
	return b
}

// wireMessageSSE 把 SSE server 接到 message biz 上。
//
// sseSrv 为 nil（未装配 SSE）时返回原 biz——**降级语义**：站内信仍落库、
// 收件箱可拉取，只是没有实时推送。
func wireMessageSSE(sseSrv transport.Server, biz *msgbiz.Biz) *msgbiz.Biz {
	if sseSrv == nil || biz == nil {
		return biz
	}
	srv, ok := sseSrv.(*baldsse.Server)
	if !ok {
		log.Warn(context.Background(), "sse server type assertion failed, realtime push disabled")
		return biz
	}
	biz.SetPublisher(sseMessagePublisher{srv: srv})
	log.Info(context.Background(), "message domain wired to SSE (realtime push enabled)")
	return biz
}
