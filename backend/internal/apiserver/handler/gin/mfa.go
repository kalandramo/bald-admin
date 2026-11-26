// Package gin 提供 MFA 的 HTTP service 实现。
package gin

// mfa.go MFA REST service 实现（接口由 gen domain 从 mfa.proto 派生，见
// mfa.bind.gen.go）。迁移前是手写 RegisterMFA，现在保留两个 service：
// MFAPublicService 挂裸 e（公开 challenge/verify），MFAService 挂 AuthedGroup。
// ctx 取 tenant/user、biz 调用、mapMFAErr（reason 保形）+ PB 响应。4 条未实现
// 路由按 D2 返回 Unimplemented → 501。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/authn"
	"google.golang.org/protobuf/proto"

	mfav1 "github.com/kalandramo/bald-admin/api/gen/go/mfa/v1"
	mfabiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/mfa"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
	"github.com/kalandramo/bald-admin/internal/security/mfa"
)

// 两个 service 实现。
type mfaPublicService struct{ biz *mfabiz.Biz }
type mfaService struct{ biz *mfabiz.Biz }

func NewMFAPublicService(biz *mfabiz.Biz) *mfaPublicService { return &mfaPublicService{biz: biz} }
func NewMFAService(biz *mfabiz.Biz) *mfaService             { return &mfaService{biz: biz} }

// mfaOp 取租户 ID 与用户 ID（服务端 ctx 注入，防客户端伪造）。
func mfaOp(ctx context.Context) (string, string) {
	claims := authn.AuthClaimsFromContext(ctx)
	if claims == nil {
		return "", ""
	}
	return claims.TenantID, claims.Subject
}

// ---- MFAPublicService（公开）----

func (s *mfaPublicService) VerifyChallenge(ctx context.Context, req *mfav1.VerifyChallengeRequest) (*mfav1.VerifyChallengeResponse, error) {
	if _, err := s.biz.VerifyChallenge(ctx, req.GetOperationId(), req.GetTotpCode()); err != nil {
		return nil, mapMFAErr(err)
	}
	return &mfav1.VerifyChallengeResponse{Success: proto.Bool(true)}, nil
}

// ---- MFAService ----

func (s *mfaService) GetStatus(ctx context.Context, _ *mfav1.GetStatusRequest) (*mfav1.GetStatusResponse, error) {
	tid, uid := mfaOp(ctx)
	st, err := s.biz.GetStatus(ctx, tid, uid)
	if err != nil {
		return nil, mapMFAErr(err)
	}
	return convert.GetStatusResponse(st), nil
}

func (s *mfaService) ListEnrolled(ctx context.Context, _ *mfav1.ListEnrolledRequest) (*mfav1.ListEnrolledResponse, error) {
	tid, uid := mfaOp(ctx)
	items, err := s.biz.ListEnrolled(ctx, tid, uid)
	if err != nil {
		return nil, mapMFAErr(err)
	}
	out := make([]*mfav1.EnrolledMethod, 0, len(items))
	for i := range items {
		out = append(out, convert.EnrolledMethodToPB(&items[i]))
	}
	return &mfav1.ListEnrolledResponse{Items: out}, nil
}

func (s *mfaService) StartEnroll(ctx context.Context, _ *mfav1.StartEnrollRequest) (*mfav1.StartEnrollResponse, error) {
	tid, uid := mfaOp(ctx)
	res, err := s.biz.StartEnroll(ctx, tid, uid)
	if err != nil {
		return nil, mapMFAErr(err)
	}
	return convert.StartEnrollResponse(res), nil
}

func (s *mfaService) ConfirmEnroll(ctx context.Context, req *mfav1.ConfirmEnrollRequest) (*mfav1.ConfirmEnrollResponse, error) {
	tid, uid := mfaOp(ctx)
	credID, err := s.biz.ConfirmEnroll(ctx, tid, uid, req.GetOperationId(), req.GetTotpCode(), req.GetDisplay())
	if err != nil {
		return nil, mapMFAErr(err)
	}
	return &mfav1.ConfirmEnrollResponse{Success: proto.Bool(true), CredentialId: credID}, nil
}

func (s *mfaService) Disable(ctx context.Context, req *mfav1.DisableRequest) (*mfav1.DisableResponse, error) {
	tid, uid := mfaOp(ctx)
	target := uid
	if req.GetUserId() != "" {
		target = req.GetUserId() // 管理端重置（权限由 authz 挡）
	}
	if err := s.biz.Disable(ctx, tid, target, req.GetCredentialId()); err != nil {
		return nil, mapMFAErr(err)
	}
	return &mfav1.DisableResponse{Message: "disabled"}, nil
}

func (s *mfaService) RevokeDevice(ctx context.Context, req *mfav1.RevokeDeviceRequest) (*mfav1.RevokeDeviceResponse, error) {
	tid, uid := mfaOp(ctx)
	target := uid
	if req.GetUserId() != "" {
		target = req.GetUserId()
	}
	if err := s.biz.RevokeDevice(ctx, tid, target, req.GetCredentialId()); err != nil {
		return nil, mapMFAErr(err)
	}
	return &mfav1.RevokeDeviceResponse{Message: "revoked"}, nil
}

// ---- 4 条未实现（501，D2）----

func (s *mfaService) StartChallenge(_ context.Context, _ *mfav1.StartChallengeRequest) (*mfav1.StartChallengeResponse, error) {
	return nil, berrors.Unimplemented("mfa/not_implemented").WithMessage("StartMFAChallenge: not implemented in source project")
}

func (s *mfaService) GenerateBackupCodes(_ context.Context, _ *mfav1.GenerateBackupCodesRequest) (*mfav1.GenerateBackupCodesResponse, error) {
	return nil, berrors.Unimplemented("mfa/not_implemented").WithMessage("GenerateBackupCodes: not implemented in source project")
}

func (s *mfaService) ListBackupCodes(_ context.Context, _ *mfav1.ListBackupCodesRequest) (*mfav1.ListBackupCodesResponse, error) {
	return nil, berrors.Unimplemented("mfa/not_implemented").WithMessage("ListBackupCodes: not implemented in source project")
}

func (s *mfaService) CreateBackupCodes(_ context.Context, _ *mfav1.CreateBackupCodesRequest) (*mfav1.CreateBackupCodesResponse, error) {
	return nil, berrors.Unimplemented("mfa/not_implemented").WithMessage("ListBackupCodes: not implemented in source project")
}

// mapMFAErr 映射 MFA 域 biz 错误为固定 reason（D6：与迁移前 writeMFAErr 逐字一致）。
func mapMFAErr(err error) error {
	switch {
	case errors.Is(err, mfabiz.ErrUnimplemented):
		return berrors.Unimplemented("mfa/not_implemented").WithMessage("%s", err)
	case errors.Is(err, mfa.ErrEnrollExists):
		return berrors.AlreadyExists("mfa/already_enrolled").WithMessage("%s", err)
	case errors.Is(err, mfa.ErrOperationInvalid):
		return berrors.BadRequest("mfa/invalid_operation").WithMessage("%s", err)
	case errors.Is(err, mfa.ErrUserMismatch):
		return berrors.PermissionDenied("mfa/user_mismatch").WithMessage("%s", err)
	case errors.Is(err, mfabiz.ErrTooFrequent):
		return berrors.ResourceExhausted("mfa/too_frequent").WithMessage("%s", err)
	case errors.Is(err, mfa.ErrInvalidCode):
		return berrors.Unauthenticated("mfa/invalid_code").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
