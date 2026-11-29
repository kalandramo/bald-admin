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

// bindErr 统一绑定失败响应：INVALID_ARGUMENT（400）+ message=错误串、无 details——
// 与 grpc-gateway 对非法请求体的转码形状一致。bindPB 与 c.ShouldBindJSON 的失败
// 都走这里。
func bindErr(c *gingonic.Context, err error) {
	web.ErrorResponse(c, berrors.BadRequest("").WithMessage("%s", err))
}

// pbValidator 是 gin 面共享的校验器单例（懒初始化，构造失败时 panic —— 注解
// 写错应当在首次使用时立即暴露，而非静默放行全部请求）。
var pbValidator = validation.MustNew()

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
