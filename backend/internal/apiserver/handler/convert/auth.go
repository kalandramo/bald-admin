package convert

// auth.go 认证域 biz DTO → proto 投影。
// 所有 response 逐字保留迁移前 `c.JSON(...)` 顶层直出 DTO 的形状（无包裹）。
// expires_at 是 Unix 秒，改 Timestamp（D5）；blocked_until 按 D5 保 uint32。

import (
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	authv1 "github.com/kalandramo/bald-admin/api/gen/go/auth/v1"
	authbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/auth"
)

// TokenPairToResponse 把 authbiz.TokenPair 投影为 Login/Refresh response 的平铺字段。
// 两个 response 字段同构，用私有中间态复用。
type tokenPairFlat struct {
	AccessToken  string
	ExpiresAt    *timestamppb.Timestamp
	RefreshToken string
	TokenType    string
}

func tokenPairFields(p *authbiz.TokenPair) tokenPairFlat {
	if p == nil {
		return tokenPairFlat{}
	}
	f := tokenPairFlat{
		AccessToken: p.AccessToken, RefreshToken: p.RefreshToken, TokenType: p.TokenType,
	}
	if p.ExpiresAt != 0 {
		f.ExpiresAt = timestamppb.New(time.Unix(p.ExpiresAt, 0))
	}
	return f
}

// LoginResponse 构造登录响应（平铺 TokenPair 字段）。
func LoginResponse(p *authbiz.TokenPair) *authv1.LoginResponse {
	f := tokenPairFields(p)
	return &authv1.LoginResponse{
		AccessToken: f.AccessToken, ExpiresAt: f.ExpiresAt,
		RefreshToken: f.RefreshToken, TokenType: f.TokenType,
	}
}

// RefreshTokenResponse 构造刷新响应（平铺 TokenPair 字段）。
func RefreshTokenResponse(p *authbiz.TokenPair) *authv1.RefreshTokenResponse {
	f := tokenPairFields(p)
	return &authv1.RefreshTokenResponse{
		AccessToken: f.AccessToken, ExpiresAt: f.ExpiresAt,
		RefreshToken: f.RefreshToken, TokenType: f.TokenType,
	}
}

// CaptchaResponse 构造验证码响应（平铺 CaptchaResult 字段）。
func CaptchaResponse(m *authbiz.CaptchaResult) *authv1.GenerateCaptchaResponse {
	if m == nil {
		return &authv1.GenerateCaptchaResponse{}
	}
	return &authv1.GenerateCaptchaResponse{CaptchaId: m.CaptchaID, ImageBase64: m.ImageBase64}
}

// RegisterResponse 构造注册响应（平铺 RegisterResult 字段）。
func RegisterResponse(m *authbiz.RegisterResult) *authv1.RegisterResponse {
	if m == nil {
		return &authv1.RegisterResponse{}
	}
	return &authv1.RegisterResponse{UserId: m.UserID, Id: m.ID}
}

// ValidateTokenResponse 构造 token 校验响应（平铺 ValidateResult 字段）。
// valid 是 optional bool，恒显式输出（迁移前 gin.H 恒带 valid key）。
func ValidateTokenResponse(m *authbiz.ValidateResult) *authv1.ValidateTokenResponse {
	if m == nil {
		return &authv1.ValidateTokenResponse{Valid: proto.Bool(false)}
	}
	pb := &authv1.ValidateTokenResponse{
		Valid: proto.Bool(m.Valid), Subject: m.Subject,
		Username: m.Username, TenantId: m.TenantID, Reason: m.Reason,
	}
	if m.ExpiresAt != 0 {
		pb.ExpiresAt = timestamppb.New(time.Unix(m.ExpiresAt, 0))
	}
	return pb
}

// WhoAmIResponse 构造 whoami 响应（平铺 UserInfo 字段）。
func WhoAmIResponse(m *authbiz.UserInfo) *authv1.WhoAmIResponse {
	if m == nil {
		return &authv1.WhoAmIResponse{}
	}
	return &authv1.WhoAmIResponse{
		Username: m.Username, UserId: m.UserID, TenantId: m.TenantID,
		Roles: m.Roles, TokenType: m.TokenType,
	}
}

// BlockTokenResponse 构造封禁响应（blocked_until 零值不输出，保 presence）。
func BlockTokenResponse(until time.Time) *authv1.BlockTokenResponse {
	pb := &authv1.BlockTokenResponse{}
	if !until.IsZero() {
		pb.BlockedUntil = proto.Uint32(uint32(until.Unix()))
	}
	return pb
}
