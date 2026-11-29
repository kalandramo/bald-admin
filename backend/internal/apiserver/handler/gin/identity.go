// Package gin 提供 identity 扩展域的 HTTP service 实现。
package gin

// identity.go identity 扩展域 REST service 实现（接口由 gen domain 从
// identity.proto 派生，见 identity.bind.gen.go）。迁移前是手写 RegisterIdentity，
// 现在保留四个 service：IdentityPublicService 挂裸 e（公开 verify），其余挂
// AuthedGroup。ctx 取 tenant/user、biz 调用、mapIdentityErr（reason 保形）+ PB 响应。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/pkg/authn"
	"google.golang.org/protobuf/proto"

	identityv1 "github.com/kalandramo/bald-admin/api/gen/go/identity/v1"
	identitybiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/identity"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// 四个 service 实现。
type identityPublicService struct{ biz *identitybiz.Biz }
type credentialService struct{ biz *identitybiz.Biz }
type loginPolicyService struct{ biz *identitybiz.Biz }
type profileService struct{ biz *identitybiz.Biz }

func NewIdentityPublicService(biz *identitybiz.Biz) *identityPublicService {
	return &identityPublicService{biz: biz}
}
func NewCredentialService(biz *identitybiz.Biz) *credentialService {
	return &credentialService{biz: biz}
}
func NewLoginPolicyService(biz *identitybiz.Biz) *loginPolicyService {
	return &loginPolicyService{biz: biz}
}
func NewProfileService(biz *identitybiz.Biz) *profileService {
	return &profileService{biz: biz}
}

// identityOp 取租户 ID 与用户 ID（服务端 ctx 注入，防客户端伪造）。
func identityOp(ctx context.Context) (string, string) {
	claims := authn.AuthClaimsFromContext(ctx)
	if claims == nil {
		return "", ""
	}
	return claims.TenantID, claims.Subject
}

// ---- IdentityPublicService（公开）----

func (s *identityPublicService) VerifyCredential(ctx context.Context, req *identityv1.VerifyCredentialRequest) (*identityv1.VerifyCredentialResponse, error) {
	valid, userID, err := s.biz.VerifyCredential(ctx, req.GetIdentityType(), req.GetIdentifier(), req.GetPassword())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.VerifyCredentialResponse{Valid: proto.Bool(valid), UserId: userID}, nil
}

// ---- CredentialService ----

func (s *credentialService) CreateCredential(ctx context.Context, req *identityv1.CreateCredentialRequest) (*identityv1.CreateCredentialResponse, error) {
	tid, _ := identityOp(ctx)
	res, err := s.biz.CreateCredential(ctx, identitybiz.Credential{
		UserID: req.GetUserId(), TenantID: tid,
		IdentityType: req.GetIdentityType(), Identifier: req.GetIdentifier(),
		CredentialType: req.GetCredentialType(),
	}, req.GetPassword())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return convert.CreateCredentialResponse(res), nil
}

func (s *credentialService) ListCredentials(ctx context.Context, req *identityv1.ListCredentialsRequest) (*identityv1.ListCredentialsResponse, error) {
	items, err := s.biz.ListCredentials(ctx, req.GetUserId())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	out := make([]*identityv1.Credential, 0, len(items))
	for i := range items {
		out = append(out, convert.CredentialToPB(&items[i]))
	}
	return &identityv1.ListCredentialsResponse{Items: out}, nil
}

func (s *credentialService) GetCredential(ctx context.Context, req *identityv1.GetCredentialRequest) (*identityv1.GetCredentialResponse, error) {
	res, err := s.biz.GetCredential(ctx, req.GetId())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return convert.GetCredentialResponse(res), nil
}

func (s *credentialService) GetCredentialByIdentifier(ctx context.Context, req *identityv1.GetCredentialByIdentifierRequest) (*identityv1.GetCredentialByIdentifierResponse, error) {
	res, err := s.biz.GetCredentialByIdentifier(ctx, req.GetIdentityType(), req.GetIdentifier())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return convert.GetCredentialByIdentifierResponse(res), nil
}

func (s *credentialService) DeleteCredential(ctx context.Context, req *identityv1.DeleteCredentialRequest) (*identityv1.DeleteCredentialResponse, error) {
	if err := s.biz.DeleteCredential(ctx, req.GetId()); err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.DeleteCredentialResponse{Message: "deleted"}, nil
}

func (s *credentialService) ChangeCredential(ctx context.Context, req *identityv1.ChangeCredentialRequest) (*identityv1.ChangeCredentialResponse, error) {
	if err := s.biz.ChangeCredential(ctx, req.GetIdentityType(), req.GetIdentifier(), req.GetOldPassword(), req.GetNewPassword()); err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.ChangeCredentialResponse{Message: "changed"}, nil
}

func (s *credentialService) ResetCredential(ctx context.Context, req *identityv1.ResetCredentialRequest) (*identityv1.ResetCredentialResponse, error) {
	if err := s.biz.ResetCredential(ctx, req.GetIdentityType(), req.GetIdentifier(), req.GetNewPassword()); err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.ResetCredentialResponse{Message: "reset"}, nil
}

// ---- LoginPolicyService ----

func (s *loginPolicyService) CreatePolicy(ctx context.Context, req *identityv1.CreatePolicyRequest) (*identityv1.CreatePolicyResponse, error) {
	tid, uid := identityOp(ctx)
	res, err := s.biz.CreatePolicy(ctx, tid, uid, identitybiz.Policy{
		TargetID: req.GetTargetId(), Type: req.GetType(), Method: req.GetMethod(),
		Value: req.GetValue(), Reason: req.GetReason(),
	})
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return convert.CreatePolicyResponse(res), nil
}

func (s *loginPolicyService) ListPolicies(ctx context.Context, _ *identityv1.ListPoliciesRequest) (*identityv1.ListPoliciesResponse, error) {
	tid, _ := identityOp(ctx)
	items, err := s.biz.ListPolicies(ctx, tid)
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	out := make([]*identityv1.Policy, 0, len(items))
	for i := range items {
		out = append(out, convert.PolicyToPB(&items[i]))
	}
	return &identityv1.ListPoliciesResponse{Items: out}, nil
}

func (s *loginPolicyService) CountPolicies(ctx context.Context, _ *identityv1.CountPoliciesRequest) (*identityv1.CountPoliciesResponse, error) {
	tid, _ := identityOp(ctx)
	n, err := s.biz.CountPolicies(ctx, tid)
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.CountPoliciesResponse{Total: uint32(n)}, nil
}

func (s *loginPolicyService) GetPolicy(ctx context.Context, req *identityv1.GetPolicyRequest) (*identityv1.GetPolicyResponse, error) {
	res, err := s.biz.GetPolicy(ctx, req.GetId())
	if err != nil {
		return nil, mapIdentityErr(err)
	}
	return convert.GetPolicyResponse(res), nil
}

func (s *loginPolicyService) DeletePolicy(ctx context.Context, req *identityv1.DeletePolicyRequest) (*identityv1.DeletePolicyResponse, error) {
	if err := s.biz.DeletePolicy(ctx, req.GetId()); err != nil {
		return nil, mapIdentityErr(err)
	}
	return &identityv1.DeletePolicyResponse{Message: "deleted"}, nil
}

// ---- ProfileService（501）----

func (s *profileService) BindContact(_ context.Context, _ *identityv1.BindContactRequest) (*identityv1.BindContactResponse, error) {
	return nil, berrors.Unimplemented("identity/not_implemented").WithMessage("BindContact: not implemented in source project")
}

func (s *profileService) VerifyContact(_ context.Context, _ *identityv1.VerifyContactRequest) (*identityv1.VerifyContactResponse, error) {
	return nil, berrors.Unimplemented("identity/not_implemented").WithMessage("VerifyContact: not implemented in source project")
}

// mapIdentityErr 映射 identity 域 biz 错误为固定 reason（D6：与迁移前 writeIdentityErr 逐字一致）。
func mapIdentityErr(err error) error {
	switch {
	case errors.Is(err, identitybiz.ErrUnimplemented):
		return berrors.Unimplemented("identity/not_implemented").WithMessage("%s", err)
	case errors.Is(err, identitybiz.ErrNotFound):
		return berrors.NotFound("identity/not_found").WithMessage("%s", err)
	case errors.Is(err, identitybiz.ErrConflict):
		return berrors.AlreadyExists("identity/conflict").WithMessage("%s", err)
	case errors.Is(err, identitybiz.ErrValidation):
		return berrors.BadRequest("identity/invalid_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
