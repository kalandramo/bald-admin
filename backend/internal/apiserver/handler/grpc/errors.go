package grpc

// errors.go gRPC service 共享的错误归一化 helper。
//
// biz 层错误经 fmt.Errorf %w 包装 store 哨兵错误（ErrNotFound/ErrConflict）或
// berrors（校验/前置条件），此处按语义归一化后交 ErrorInterceptor 统一转 gRPC
// status——避免各 service 把内部错误一刀切折叠成 NotFound（掩盖故障、误导排障）。

import (
	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/storeerr"
)

// notFoundOr 把 store.ErrNotFound 归一化为 berrors.NotFound(reason)——
// reason 用「域/稳定标识」风格（如 "user/not_found"），message 与 gin 面
// 同形（"%s not found"，readable 为人读资源名），三面一份契约。
// 其余错误透传（berrors 保持原 code；未知错误由 ErrorInterceptor 兜底 Unknown）。
//
// 哨兵→berrors 的判定与构造统一走 storeerr.ToBError（与 gin 面 writeBizErr
// 同一闸门，消除 J2 重复税）；CodeNotFound 守卫保证 gRPC 面只把 NotFound 归一
// 化——ErrConflict/ErrInvalidToken 在此仍透传，与本函数改造前的语义一致。
func notFoundOr(err error, reason, readable string) error {
	be, ok := storeerr.ToBError(err, reason)
	if ok && be.Code == berrors.CodeNotFound {
		return be.WithMessage("%s not found", readable)
	}
	return err
}
