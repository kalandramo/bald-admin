package convert

// identity.go identity 扩展域的 biz DTO → proto 投影。
// Create/Get response 逐字保留迁移前 `c.JSON(...)` 顶层直出 DTO 的形状（无包裹）。
// created_at 是 Unix 秒（biz 从 model.CreatedAt.Unix() 得来），转 Timestamp（D5）。

import (
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	identityv1 "github.com/kalandramo/bald-admin/api/gen/go/identity/v1"
	identitybiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/identity"
)

// CredentialToPB identitybiz.Credential → proto Credential。
func CredentialToPB(m *identitybiz.Credential) *identityv1.Credential {
	if m == nil {
		return nil
	}
	pb := &identityv1.Credential{
		Id: m.ID, UserId: m.UserID, TenantId: m.TenantID,
		IdentityType: m.IdentityType, Identifier: m.Identifier,
		CredentialType: m.CredentialType, Status: m.Status,
	}
	if m.CreatedAt != 0 {
		pb.CreatedAt = timestamppb.New(time.Unix(m.CreatedAt, 0))
	}
	return pb
}

// PolicyToPB identitybiz.Policy → proto Policy。
func PolicyToPB(m *identitybiz.Policy) *identityv1.Policy {
	if m == nil {
		return nil
	}
	pb := &identityv1.Policy{
		Id: m.ID, TenantId: m.TenantID, TargetId: m.TargetID,
		Type: m.Type, Method: m.Method, Value: m.Value, Reason: m.Reason,
	}
	if m.CreatedAt != 0 {
		pb.CreatedAt = timestamppb.New(time.Unix(m.CreatedAt, 0))
	}
	return pb
}

// CreateCredentialResponse 构造创建响应（平铺 Credential 字段）。
func CreateCredentialResponse(m *identitybiz.Credential) *identityv1.CreateCredentialResponse {
	if m == nil {
		return &identityv1.CreateCredentialResponse{}
	}
	pb := CredentialToPB(m)
	return &identityv1.CreateCredentialResponse{
		Id: pb.Id, UserId: pb.UserId, TenantId: pb.TenantId,
		IdentityType: pb.IdentityType, Identifier: pb.Identifier,
		CredentialType: pb.CredentialType, Status: pb.Status, CreatedAt: pb.CreatedAt,
	}
}

// GetCredentialResponse 构造查询响应（平铺 Credential 字段）。
func GetCredentialResponse(m *identitybiz.Credential) *identityv1.GetCredentialResponse {
	if m == nil {
		return &identityv1.GetCredentialResponse{}
	}
	pb := CredentialToPB(m)
	return &identityv1.GetCredentialResponse{
		Id: pb.Id, UserId: pb.UserId, TenantId: pb.TenantId,
		IdentityType: pb.IdentityType, Identifier: pb.Identifier,
		CredentialType: pb.CredentialType, Status: pb.Status, CreatedAt: pb.CreatedAt,
	}
}

// GetCredentialByIdentifierResponse 构造按标识查询响应（平铺 Credential 字段）。
func GetCredentialByIdentifierResponse(m *identitybiz.Credential) *identityv1.GetCredentialByIdentifierResponse {
	if m == nil {
		return &identityv1.GetCredentialByIdentifierResponse{}
	}
	pb := CredentialToPB(m)
	return &identityv1.GetCredentialByIdentifierResponse{
		Id: pb.Id, UserId: pb.UserId, TenantId: pb.TenantId,
		IdentityType: pb.IdentityType, Identifier: pb.Identifier,
		CredentialType: pb.CredentialType, Status: pb.Status, CreatedAt: pb.CreatedAt,
	}
}

// CreatePolicyResponse 构造创建响应（平铺 Policy 字段）。
func CreatePolicyResponse(m *identitybiz.Policy) *identityv1.CreatePolicyResponse {
	if m == nil {
		return &identityv1.CreatePolicyResponse{}
	}
	pb := PolicyToPB(m)
	return &identityv1.CreatePolicyResponse{
		Id: pb.Id, TenantId: pb.TenantId, TargetId: pb.TargetId,
		Type: pb.Type, Method: pb.Method, Value: pb.Value,
		Reason: pb.Reason, CreatedAt: pb.CreatedAt,
	}
}

// GetPolicyResponse 构造查询响应（平铺 Policy 字段）。
func GetPolicyResponse(m *identitybiz.Policy) *identityv1.GetPolicyResponse {
	if m == nil {
		return &identityv1.GetPolicyResponse{}
	}
	pb := PolicyToPB(m)
	return &identityv1.GetPolicyResponse{
		Id: pb.Id, TenantId: pb.TenantId, TargetId: pb.TargetId,
		Type: pb.Type, Method: pb.Method, Value: pb.Value,
		Reason: pb.Reason, CreatedAt: pb.CreatedAt,
	}
}
