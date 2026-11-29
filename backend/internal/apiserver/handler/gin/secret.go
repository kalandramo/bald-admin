package gin

// secret.go 受限资源（secret）REST service 实现（接口由 gen domain 从
// secret.proto 派生，见 secret.bind.gen.go）。
//
// 契约说明：GetSecretResponse 在 proto 侧补了 name/tenant_id（与手写时代
// REST model JSON 对齐的加性演化），迁移后前端拿超集形状（多 viewer，审计
// 语义）；路径对齐现网单数段 /v1/secret/{id}。
//
// 租户隔离：经真实 DAL 读取，自动受 ctx 租户隔离约束；越权跨租户检索被
// store 拦为 404（与 gRPC 面同一 biz 路径：cache-aside + 租户隔离，错误同源）。

import (
	"context"

	secretv1 "github.com/kalandramo/bald-admin/api/gen/go/secret/v1"
	secretbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/secret"

	"github.com/kalandramo/bald/pkg/authn"
)

// secretService 实现 SecretService REST 接口。
type secretService struct {
	biz *secretbiz.SecretBiz
}

// NewSecretService 构造 secret 域 REST service 实现。
func NewSecretService(biz *secretbiz.SecretBiz) *secretService {
	return &secretService{biz: biz}
}

func (s *secretService) GetSecret(ctx context.Context, req *secretv1.GetSecretRequest) (*secretv1.GetSecretResponse, error) {
	// 经真实 DAL 读取，自动受 ctx 租户隔离约束；越权跨租户检索被 store 拦为 404。
	item, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404（含跨租户）、缓存/内部→500
	}
	// viewer = 操作者（审计语义；与 gRPC 面 GetSecret 同一取用）。
	viewer := ""
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		viewer = claims.Name
	}
	return &secretv1.GetSecretResponse{
		Id:       item.ID,
		Name:     item.Name,
		Content:  item.Content,
		TenantId: item.TenantID,
		Viewer:   viewer,
	}, nil
}

func (s *secretService) DeleteSecret(ctx context.Context, req *secretv1.DeleteSecretRequest) (*secretv1.DeleteSecretResponse, error) {
	// 真实删除，经 biz 落 store；跨租户/不存在返回 404（与 Get 一致）。
	ok, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("secret/not_found", "secret not found")
	}
	return &secretv1.DeleteSecretResponse{Deleted: req.GetId()}, nil
}
