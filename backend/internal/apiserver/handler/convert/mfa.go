package convert

// mfa.go MFA 域的 biz DTO → proto 投影。
// GetStatus/StartEnroll response 逐字保留迁移前 `c.JSON(...)` 顶层直出 DTO 的形状。
// 时间戳（CreatedAt/LastUsedAt/ExpiresAt）是 Unix 秒，转 Timestamp（D5）。

import (
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	mfav1 "github.com/kalandramo/bald-admin/api/gen/go/mfa/v1"
	mfabiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/mfa"
)

// EnrolledMethodToPB mfabiz.EnrolledMethod → proto。
func EnrolledMethodToPB(m *mfabiz.EnrolledMethod) *mfav1.EnrolledMethod {
	if m == nil {
		return nil
	}
	pb := &mfav1.EnrolledMethod{
		Id: m.ID, Method: m.Method, Display: m.Display, Enabled: proto.Bool(m.Enabled),
	}
	if m.CreatedAt != 0 {
		pb.CreatedAt = timestamppb.New(time.Unix(m.CreatedAt, 0))
	}
	if m.LastUsedAt != 0 {
		pb.LastUsedAt = timestamppb.New(time.Unix(m.LastUsedAt, 0))
	}
	return pb
}

// StatusToPB mfabiz.Status → proto Status。
func StatusToPB(m *mfabiz.Status) *mfav1.Status {
	if m == nil {
		return nil
	}
	pb := &mfav1.Status{Enabled: proto.Bool(m.Enabled), Enforcement: m.Enforced}
	for i := range m.Enrolled {
		pb.Enrolled = append(pb.Enrolled, EnrolledMethodToPB(&m.Enrolled[i]))
	}
	return pb
}

// StartEnrollResultToPB mfabiz.StartEnrollResult → proto。
func StartEnrollResultToPB(m *mfabiz.StartEnrollResult) *mfav1.StartEnrollResult {
	if m == nil {
		return nil
	}
	pb := &mfav1.StartEnrollResult{
		OperationId: m.OperationID, Secret: m.Secret, OtpAuthUrl: m.OTPAuthURL,
	}
	if m.ExpiresAt != 0 {
		pb.ExpiresAt = timestamppb.New(time.Unix(m.ExpiresAt, 0))
	}
	return pb
}

// GetStatusResponse 构造查询响应（平铺 Status 字段）。
func GetStatusResponse(m *mfabiz.Status) *mfav1.GetStatusResponse {
	pb := StatusToPB(m)
	if pb == nil {
		return &mfav1.GetStatusResponse{}
	}
	return &mfav1.GetStatusResponse{
		Enabled: pb.Enabled, Enforcement: pb.Enforcement, Enrolled: pb.Enrolled,
	}
}

// StartEnrollResponse 构造注册响应（平铺 StartEnrollResult 字段）。
func StartEnrollResponse(m *mfabiz.StartEnrollResult) *mfav1.StartEnrollResponse {
	pb := StartEnrollResultToPB(m)
	if pb == nil {
		return &mfav1.StartEnrollResponse{}
	}
	return &mfav1.StartEnrollResponse{
		OperationId: pb.OperationId, Secret: pb.Secret,
		OtpAuthUrl: pb.OtpAuthUrl, ExpiresAt: pb.ExpiresAt,
	}
}
