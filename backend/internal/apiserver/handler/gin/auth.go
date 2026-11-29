// Package gin 提供 bald-admin 的 HTTP service 实现（协议层）。
//
// 本文件演示认证授权范式：biz 经 service 调用，handler 仅做协议转换与中间件
// 接线，不写入认证/授权策略。REST 面由 gen domain 从 auth.proto 注解派生
// （三个 service），迁移前是手写 RegisterAuth。
package gin

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"

	authv1 "github.com/kalandramo/bald-admin/api/gen/go/auth/v1"
	authbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/auth"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
	securityaudit "github.com/kalandramo/bald-admin/internal/security/audit"
)

// 三个 service 实现。
type authPublicService struct{ biz *authbiz.Biz }
type authLogoutService struct{ biz *authbiz.Biz }
type authTokenService struct{ biz *authbiz.Biz }

func NewAuthPublicService(biz *authbiz.Biz) *authPublicService { return &authPublicService{biz: biz} }
func NewAuthLogoutService(biz *authbiz.Biz) *authLogoutService { return &authLogoutService{biz: biz} }
func NewAuthTokenService(biz *authbiz.Biz) *authTokenService   { return &authTokenService{biz: biz} }

// ---- AuthPublicService（公开）----

func (s *authPublicService) Login(ctx context.Context, req *authv1.LoginRequest) (*authv1.LoginResponse, error) {
	// D4：ClientIP/UA 从 ctx 注入（服务端强制覆盖，不信 body）。
	ip, ua := securityaudit.ClientInfoFromContext(ctx)
	pair, err := s.biz.Login(ctx, authbiz.Credential{
		Username: req.GetUsername(), Password: req.GetPassword(),
		ClientIP: ip, UserAgent: ua,
	})
	if err != nil {
		return nil, mapLoginErr(err)
	}
	return convert.LoginResponse(pair), nil
}

func (s *authPublicService) RefreshToken(ctx context.Context, req *authv1.RefreshTokenRequest) (*authv1.RefreshTokenResponse, error) {
	pair, err := s.biz.RefreshToken(ctx, req.GetRefreshToken())
	if err != nil {
		if errors.Is(err, authbiz.ErrRefreshInvalid) {
			return nil, berrors.Unauthenticated("auth/invalid_refresh_token").WithMessage("%s", err)
		}
		return nil, mapBizErr(err)
	}
	return convert.RefreshTokenResponse(pair), nil
}

func (s *authPublicService) GenerateCaptcha(ctx context.Context, _ *authv1.GenerateCaptchaRequest) (*authv1.GenerateCaptchaResponse, error) {
	res, err := s.biz.GenerateCaptcha(ctx)
	if err != nil {
		if errors.Is(err, authbiz.ErrCaptchaUnavailable) {
			return nil, berrors.Unavailable("auth/captcha_unavailable").WithMessage("%s", err)
		}
		return nil, mapBizErr(err)
	}
	return convert.CaptchaResponse(res), nil
}

func (s *authPublicService) VerifyCaptcha(ctx context.Context, req *authv1.VerifyCaptchaRequest) (*authv1.VerifyCaptchaResponse, error) {
	valid, err := s.biz.VerifyCaptcha(ctx, req.GetCaptchaId(), req.GetUserInput())
	if err != nil {
		if errors.Is(err, authbiz.ErrCaptchaUnavailable) {
			return nil, berrors.Unavailable("auth/captcha_unavailable").WithMessage("%s", err)
		}
		return nil, mapBizErr(err)
	}
	return &authv1.VerifyCaptchaResponse{Valid: &valid}, nil
}

func (s *authPublicService) Register(ctx context.Context, req *authv1.RegisterRequest) (*authv1.RegisterResponse, error) {
	res, err := s.biz.RegisterUser(ctx, authbiz.RegisterInput{
		Username: req.GetUsername(), Password: req.GetPassword(),
		TenantCode: req.GetTenantCode(), Email: req.GetEmail(),
	})
	if err != nil {
		return nil, mapRegisterErr(err)
	}
	return convert.RegisterResponse(res), nil
}

func (s *authPublicService) ValidateToken(ctx context.Context, req *authv1.ValidateTokenRequest) (*authv1.ValidateTokenResponse, error) {
	return convert.ValidateTokenResponse(s.biz.ValidateToken(ctx, req.GetToken())), nil
}

// ---- AuthLogoutService（authn-only，跳 authz）----

func (s *authLogoutService) Logout(ctx context.Context, _ *authv1.LogoutRequest) (*authv1.LogoutResponse, error) {
	if err := s.biz.Logout(ctx); err != nil {
		return nil, mapBizErr(err)
	}
	return &authv1.LogoutResponse{Message: "logged out"}, nil
}

// ---- AuthTokenService ----

func (s *authTokenService) ListAccessTokens(ctx context.Context, req *authv1.ListAccessTokensRequest) (*authv1.ListAccessTokensResponse, error) {
	toks, err := s.biz.ListAccessTokens(ctx, req.GetUserId())
	if err != nil {
		return nil, mapTokenErr(err)
	}
	return &authv1.ListAccessTokensResponse{AccessTokens: toks}, nil
}

func (s *authTokenService) BlockToken(ctx context.Context, req *authv1.BlockTokenRequest) (*authv1.BlockTokenResponse, error) {
	until, err := s.biz.BlockToken(ctx, req.GetUserId(), req.GetToken(), req.GetJti(), req.GetReason(), 0)
	if err != nil {
		return nil, mapTokenErr(err)
	}
	return convert.BlockTokenResponse(until), nil
}

func (s *authTokenService) UnblockToken(ctx context.Context, req *authv1.UnblockTokenRequest) (*authv1.UnblockTokenResponse, error) {
	if err := s.biz.UnblockToken(ctx, req.GetUserId(), req.GetToken(), req.GetJti()); err != nil {
		return nil, mapTokenErr(err)
	}
	return &authv1.UnblockTokenResponse{Message: "unblocked"}, nil
}

func (s *authTokenService) RevokeTokenById(ctx context.Context, req *authv1.RevokeTokenByIdRequest) (*authv1.RevokeTokenByIdResponse, error) {
	if err := s.biz.RevokeTokenById(ctx, req.GetUserId(), req.GetJti(), req.GetToken(), req.GetReason()); err != nil {
		return nil, mapTokenErr(err)
	}
	return &authv1.RevokeTokenByIdResponse{Message: "revoked"}, nil
}

func (s *authTokenService) WhoAmI(ctx context.Context, _ *authv1.WhoAmIRequest) (*authv1.WhoAmIResponse, error) {
	info, err := s.biz.WhoAmI(ctx)
	if err != nil {
		return nil, mapBizErr(err) // NotFound（认证后用户被删/停用）→404、内部→500
	}
	return convert.WhoAmIResponse(info), nil
}

// ---- 逐域错误映射（D6：保 reason，逐字对齐迁移前）----

// mapLoginErr 登录专属错误：401 凭据错 / 429 限流 / 503 熔断。
func mapLoginErr(err error) error {
	switch {
	case errors.Is(err, authbiz.ErrBadCredential):
		return berrors.Unauthenticated("auth/bad_credential").WithMessage("%s", err)
	case errors.Is(err, authbiz.ErrRateLimited):
		return berrors.ResourceExhausted("auth/rate_limited").WithMessage("%s", err)
	case errors.Is(err, authbiz.ErrLoginUnavailable):
		return berrors.Unavailable("auth/login_unavailable").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}

// mapRegisterErr 注册专属错误：400 校验/租户、409 用户名占用。
func mapRegisterErr(err error) error {
	switch {
	case errors.Is(err, authbiz.ErrRegisterValidation):
		return berrors.BadRequest("auth/invalid_registration").WithMessage("%s", err)
	case errors.Is(err, authbiz.ErrInvalidTenant):
		return berrors.BadRequest("auth/invalid_tenant").WithMessage("%s", err)
	case errors.Is(err, authbiz.ErrUsernameTaken):
		return berrors.AlreadyExists("auth/username_taken").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}

// mapTokenErr token 管理错误：503 存储不可用 / 400 入参校验。
func mapTokenErr(err error) error {
	switch {
	case errors.Is(err, authbiz.ErrTokenStoreUnavailable):
		return berrors.Unavailable("auth/token_mgmt_unavailable").WithMessage("%s", err)
	case errors.Is(err, authbiz.ErrRegisterValidation):
		return berrors.BadRequest("auth/invalid_token_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
