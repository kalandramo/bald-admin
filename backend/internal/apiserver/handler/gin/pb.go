// pb.go 统一 proto 消息的 HTTP 绑定与序列化。
//
// 为什么不用 c.ShouldBindJSON / c.JSON（encoding/json）：grpc-gateway 按 proto3 JSON
// 规范（protojson）编解码——枚举输出符号名（"FREEZE"）、Timestamp 输出 RFC3339、
// int64/uint64 输出字符串；encoding/json 会把枚举输出数字、Timestamp 输出内部字段、
// 且对 int64 输出裸数字。同一路由经 gateway（:8081）与直连 gin（:8080）会得到不同
// JSON——违反「REST 与 gRPC 同源」语义。本文件强制两侧统一 protojson。
//
// 错误出口统一走框架 web.ErrorResponse（决策⑧）：错误体与 grpc-gateway 转码的
// google.rpc.Status JSON 结构同形（{"code","message","details":[{"@type",reason,
// domain,metadata}]}），三面（gin/gRPC/gateway）一份契约。
package gin

import (
	"context"
	"errors"

	gingonic "github.com/gin-gonic/gin"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/store"
	"github.com/kalandramo/bald/pkg/storeerr"
	web "github.com/kalandramo/bald/transport/web"

	validation "github.com/kalandramo/bald/contrib/validation-protovalidate"
)

// pbJSONOpts 是本应用 protojson 的统一选项（框架 transport/web 的 per-call
// Option）：绑定宽松（DiscardUnknown）+ 响应 snake_case（UseProtoNames）。
// 注：UseProtoNames 是前端 types/api.ts 按 snake_case 建模的硬需求；默认
// camelCase 会静默错位。Content-Type 去掉 charset 与既有响应逐字节一致。
var pbJSONOpts = []web.ProtoJSONOption{
	web.WithProtoJSONOptions(
		protojson.UnmarshalOptions{DiscardUnknown: true},
		protojson.MarshalOptions{UseProtoNames: true},
	),
	web.WithContentType("application/json"),
}

// bindPB 按 proto3 JSON 规范把请求体绑定到 proto 消息。
// 复用框架 web.BindProtoRequest（body="*" 表示整包；pathVars=nil 走 query
// 兜底，与 grpc-gateway 同形）；编解码选项经 pbJSONOpts 注入。
func bindPB(c *gingonic.Context, req proto.Message) error {
	return web.BindProtoRequest(c, req, "*", nil, pbJSONOpts...)
}

// writePB 按 proto3 JSON 规范写出响应（与 grpc-gateway 转码结果一致）。
// 状态码与 Content-Type 经 pbJSONOpts + WithStatusCode 注入（框架能力）。
func writePB(c *gingonic.Context, code int, msg proto.Message) {
	opts := append(append([]web.ProtoJSONOption(nil), pbJSONOpts...), web.WithStatusCode(code))
	web.WriteProtoResponse(c, msg, nil, opts...)
}

// bindErr 统一绑定失败响应：INVALID_ARGUMENT（400）+ message=错误串、无 details——
// 与 grpc-gateway 对非法请求体的转码形状一致。bindPB 与 c.ShouldBindJSON 的失败
// 都走这里。
func bindErr(c *gingonic.Context, err error) {
	web.ErrorResponse(c, berrors.BadRequest("").WithMessage("%s", err))
}

// validatePB 对已绑定的 proto 消息执行 buf.validate 注解校验。
//
// 为什么 gin 面需要显式调用：gRPC 面经 ValidatorInterceptor 统一拦截，而 gin
// 直连路径不经过 gRPC 拦截器链——两侧必须各自触发同一份注解规则（规则本身
// 只有一份，在 proto 契约里）。gateway 转码面走 gRPC，天然被拦截器覆盖。
//
// 返回 true 表示校验通过；false 表示已写出错误响应（调用方直接 return）。
// 与 bindErr 同形：错误经 web.ErrorResponse 出口，保证三面错误体结构一致。
//
// 校验器为包级单例（protovalidate 实例预热 CEL 编译，构造一次复用）。
func validatePB(c *gingonic.Context, msg proto.Message) bool {
	if err := pbValidator.Validate(c.Request.Context(), msg); err != nil {
		web.ErrorResponse(c, err)
		return false
	}
	return true
}

// pbValidator 是 gin 面共享的校验器单例（懒初始化，构造失败时 panic —— 注解
// 写错应当在首次使用时立即暴露，而非静默放行全部请求）。
var pbValidator = validation.MustNew()

// handlePB 封装 gin 面的四步流水线：protojson 绑定 → 注解校验 → 业务处理 → protojson 写出。
//
// 为什么需要它：否则每个路由都要手写同样的流水线——
//
//	var req identityv1.CreateOrgUnitRequest
//	if err := bindPB(c, &req); err != nil { bindErr(c, err); return }
//	if !validatePB(c, &req) { return }
//	... 业务 ...
//	if err != nil { writeBizErr(c, err); return }
//	writePB(c, code, resp)
//
// 全仓 22 处重复（org 6 + dict 4 + language 3 + permission 3 + menu 2 + tenant 2 + user 2）。
// 本辅助把这四步收敛为一次调用，路由体只剩业务逻辑。
//
// **为什么不复用框架 web.HandleJSONRequest**：它内部用 c.ShouldBindJSON（encoding/json），
// 与本项目「REST/gRPC 同源、统一 protojson」的约定冲突（见本文件头注）。故自建 protojson 版。
//
// 类型参数：T 是请求消息的结构体类型，PT 是它的指针（同时满足 proto.Message），
// R 是响应消息。用 PT(new(T)) 在函数内分配请求实例——调用方无需先声明 var req。
//
// 语义与手写**逐项一致**（不是近似）：
//   - 绑定失败 → bindErr（400，与 grpc-gateway 转码形状一致）
//   - 校验失败 → validatePB 已写出错误体（buf.validate 注解规则）
//   - 业务失败 → writeBizErr（三层判定：berrors / store 哨兵 / 兜底 500）
//   - 成功 → writePB（protojson UseProtoNames，与 gateway 同形）
func handlePB[T any, PT interface {
	proto.Message
	*T
}, R proto.Message](
	c *gingonic.Context,
	code int,
	handler func(ctx context.Context, req PT) (R, error),
) {
	req := PT(new(T))
	if err := bindPB(c, req); err != nil {
		bindErr(c, err)
		return
	}
	if !validatePB(c, req) {
		return
	}
	resp, err := handler(c.Request.Context(), req)
	if err != nil {
		writeBizErr(c, err)
		return
	}
	writePB(c, code, resp)
}

// writeBizErr 统一 biz 错误 → 决策⑧错误体（三层判定语义保持）——映射归
// mapBizErr（error 形态，REST service 实现复用），本函数只负责写出。
func writeBizErr(c *gingonic.Context, err error) {
	web.ErrorResponse(c, mapBizErr(err))
}

// mapBizErr biz 错误 → 统一映射（error 形态，供 REST service 实现与
// writeBizErr 共用）：
//   - *berrors.Error → 原样（框架 ErrorResponse 主路径：httperr.CodeToHTTP
//     映射，message=可展示文案，reason/metadata 进 details）；
//   - store.ErrNotFound / ErrConflict / ErrInvalidToken 哨兵（biz 经 fmt.Errorf
//     %w 包装，errors.Is 可穿透多层）→ 经 storeerr.ToBError 统一锚定 Code 与
//     Reason（与 gRPC 面 notFoundOr 同一闸门，J2 单一实现），再 WithCause 保留
//     全链；
//   - 其余 → 原样交框架兜底 INTERNAL（500）——内部错误不得吞成 4xx，误导排障。
//
// 每个哨兵对应固定 reason（前端按 reason 程序化消费，不可改）：not_found /
// already_exists / invalid_page_token。
func mapBizErr(err error) error {
	if _, ok := berrors.FromError(err); !ok {
		if reason, ok := storeSentinelReason(err); ok {
			if be, mapped := storeerr.ToBError(err, reason); mapped {
				return be.WithCause(err)
			}
		}
	}
	return err
}

// notFound 构造业务 404（reason 是前端消费契约，不可改）。
func notFound(reason, msg string) error {
	return berrors.NotFound(reason).WithMessage("%s", msg)
}

// validateMsg 对 proto 消息执行 buf.validate 注解校验（error 形态，REST
// service 实现用；gin 直接写出的形态见 validatePB）。
//
// 为什么 REST 面需要显式调用：gRPC 面经 ValidatorInterceptor 统一拦截，而
// 生成绑定直连路径不经过 gRPC 拦截器链——两侧必须各自触发同一份注解规则。
func validateMsg(ctx context.Context, msg proto.Message) error {
	return pbValidator.Validate(ctx, msg)
}

// storeSentinelReason 把 store 哨兵映射为前端消费的稳定 reason；非哨兵返回
// (\"\", false)。reason 与改造前逐字一致（语义契约，不可改）。
func storeSentinelReason(err error) (string, bool) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		return "not_found", true
	case errors.Is(err, store.ErrConflict):
		return "already_exists", true
	case errors.Is(err, store.ErrInvalidToken):
		// 分页游标非法（框架 tokenPaginator 对非 base64/非十进制 token 返回
		// 此哨兵）→ 400。不映射会落兜底 500，把客户端错误报成服务端错误。
		return "invalid_page_token", true
	}
	return "", false
}
