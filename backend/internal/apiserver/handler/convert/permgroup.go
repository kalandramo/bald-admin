package convert

// permgroup.go 权限组域的 biz DTO → proto 转换（含 Group.children 递归、
// EvalLog.created_at 由 UnixNano → Timestamp）。

import (
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	permgroupv1 "github.com/kalandramo/bald-admin/api/gen/go/permgroup/v1"
	pgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/permgroup"
)

// GroupToPB 权限组 DTO → proto（children 递归）。
func GroupToPB(m *pgbiz.Group) *permgroupv1.Group {
	if m == nil {
		return nil
	}
	pb := &permgroupv1.Group{
		Id: m.ID, Name: m.Name, Path: m.Path, Module: m.Module,
		ParentId: m.ParentID, Status: m.Status, SortOrder: m.SortOrder,
		Remark: m.Remark,
	}
	for _, ch := range m.Children {
		pb.Children = append(pb.Children, GroupToPB(ch))
	}
	return pb
}

// groupToFlatResponse Group DTO → 平铺响应字段（create/get 顶层直接输出 Group）。
func groupFields(m *pgbiz.Group) permgroupFlat {
	if m == nil {
		return permgroupFlat{}
	}
	return permgroupFlat{
		Id: m.ID, Name: m.Name, Path: m.Path, Module: m.Module,
		ParentId: m.ParentID, Status: m.Status, SortOrder: m.SortOrder,
		Remark: m.Remark,
	}
}

// permgroupFlat 是 Group 的平铺字段集合——Create/Get response 逐字保留
// 迁移前 `c.JSON(...)` 顶层直接输出 DTO 的形状（无包裹字段）。
type permgroupFlat struct {
	Id, Name, Path, Module, ParentId, Status, Remark string
	SortOrder                                        int32
	Children                                         []*permgroupv1.Group
}

// CreateGroupResponse 构造创建响应（平铺 Group 字段）。
func CreateGroupResponse(m *pgbiz.Group) *permgroupv1.CreatePermissionGroupResponse {
	f := groupFields(m)
	if m != nil {
		for _, ch := range m.Children {
			f.Children = append(f.Children, GroupToPB(ch))
		}
	}
	return &permgroupv1.CreatePermissionGroupResponse{
		Id: f.Id, Name: f.Name, Path: f.Path, Module: f.Module,
		ParentId: f.ParentId, Status: f.Status, SortOrder: f.SortOrder,
		Remark: f.Remark, Children: f.Children,
	}
}

// GetGroupResponse 构造查询响应（平铺 Group 字段）。
func GetGroupResponse(m *pgbiz.Group) *permgroupv1.GetPermissionGroupResponse {
	f := groupFields(m)
	if m != nil {
		for _, ch := range m.Children {
			f.Children = append(f.Children, GroupToPB(ch))
		}
	}
	return &permgroupv1.GetPermissionGroupResponse{
		Id: f.Id, Name: f.Name, Path: f.Path, Module: f.Module,
		ParentId: f.ParentId, Status: f.Status, SortOrder: f.SortOrder,
		Remark: f.Remark, Children: f.Children,
	}
}

// EvalLogToPB 评估日志 DTO → proto。created_at 是 UnixNano，先还原 time.Time
// 再转 Timestamp（D5：时间戳统一 RFC3339）。零值不产出 Timestamp。
func EvalLogToPB(m *pgbiz.EvalLog) *permgroupv1.EvalLog {
	if m == nil {
		return nil
	}
	pb := &permgroupv1.EvalLog{
		Id: m.ID, UserId: m.UserID, PermissionId: m.PermissionID,
		PolicyId: m.PolicyID, RequestPath: m.RequestPath,
		RequestMethod: m.RequestMethod, Result: m.Result,
		EffectDetails: m.EffectDetails,
	}
	if m.CreatedAt != 0 {
		pb.CreatedAt = timestamppb.New(time.Unix(0, m.CreatedAt))
	}
	return pb
}

// GetEvalLogResponse 构造查询响应（平铺 EvalLog 字段）。
func GetEvalLogResponse(m *pgbiz.EvalLog) *permgroupv1.GetPolicyEvaluationLogResponse {
	pb := EvalLogToPB(m)
	if pb == nil {
		return &permgroupv1.GetPolicyEvaluationLogResponse{}
	}
	return &permgroupv1.GetPolicyEvaluationLogResponse{
		Id: pb.Id, UserId: pb.UserId, PermissionId: pb.PermissionId,
		PolicyId: pb.PolicyId, RequestPath: pb.RequestPath,
		RequestMethod: pb.RequestMethod, Result: pb.Result,
		EffectDetails: pb.EffectDetails, CreatedAt: pb.CreatedAt,
	}
}
