package convert

// model.go 基于 model 实体的域转换（tenant/user/menu/dict/language/permission/audit/file）。
//
// handler/gin 与 handler/grpc 两侧共用本包（原双份实现同构，例外见各函数注释）。

import (
	"strconv"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	auditv1 "github.com/kalandramo/bald-admin/api/gen/go/audit/v1"
	dictv1 "github.com/kalandramo/bald-admin/api/gen/go/dict/v1"
	filev1 "github.com/kalandramo/bald-admin/api/gen/go/file/v1"
	menuv1 "github.com/kalandramo/bald-admin/api/gen/go/menu/v1"
	permissionv1 "github.com/kalandramo/bald-admin/api/gen/go/permission/v1"
	tenantv1 "github.com/kalandramo/bald-admin/api/gen/go/tenant/v1"
	userv1 "github.com/kalandramo/bald-admin/api/gen/go/user/v1"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

// TenantToPB 租户 model → proto。
func TenantToPB(t *authmodel.Tenant) *tenantv1.Tenant {
	pb := &tenantv1.Tenant{
		Id:        t.ID,
		Name:      t.Name,
		Remark:    t.Remark,
		CreatedAt: timestamppb.New(t.CreatedAt),
		UpdatedAt: timestamppb.New(t.UpdatedAt),
	}
	pb.Status = tenantStatusEnum(t.Status)
	return pb
}

// tenantStatusEnum 把存储侧的状态翻成 proto 枚举。**两种写法都认**：裸名（"ON"）
// 与带前缀的枚举名（"STATUS_ON"）。
//
// 为什么必须都认：本仓各域对「枚举怎么存」的约定并不统一——菜单/字典/租户的存储侧
// 是**裸名**（种子手写 "ON"，gin 也剥前缀），而组织/职位存的是**带前缀名**
// （gin 用 `.String()` 直接落库）。直接查 `_value` 表时，裸名一律 miss → 零值 →
// protojson **省略字段**，客户端连「这个租户是停用还是冻结」都看不到。
//
// 2026-12-15 实测：种子的 3 个租户 status 全部缺失、新建租户也缺失。判据
// TestTenantToPB_StatusFromBareAndPrefixed。
func tenantStatusEnum(s string) tenantv1.Tenant_Status {
	if s == "" {
		return tenantv1.Tenant_STATUS_UNSPECIFIED
	}
	if v, ok := tenantv1.Tenant_Status_value[s]; ok {
		return tenantv1.Tenant_Status(v)
	}
	if v, ok := tenantv1.Tenant_Status_value["STATUS_"+s]; ok {
		return tenantv1.Tenant_Status(v)
	}
	return tenantv1.Tenant_STATUS_UNSPECIFIED
}

// UserToPB 用户 model → proto（密码哈希不外泄）。
func UserToPB(u *authmodel.User) *userv1.User {
	return &userv1.User{
		Id:        u.ID,
		Username:  u.Username,
		Roles:     u.RolesList(),
		CreatedAt: timestamppb.New(u.CreatedAt),
		UpdatedAt: timestamppb.New(u.UpdatedAt),
	}
}

// MenuToPB 菜单 model → proto（平铺，含枚举解析）。
func MenuToPB(m *authmodel.Menu) *menuv1.Menu {
	pb := &menuv1.Menu{
		Id:        m.ID,
		ParentId:  m.ParentID,
		Name:      m.Name,
		Path:      m.Path,
		Component: m.Component,
		Title:     m.Title,
		Icon:      m.Icon,
		Order:     m.Order,
		Remark:    m.Remark,
		CreatedAt: timestamppb.New(m.CreatedAt),
		UpdatedAt: timestamppb.New(m.UpdatedAt),
	}
	pb.Type = menuTypeEnum(m.Type)
	pb.Status = menuStatusEnum(m.Status)
	return pb
}

// menuTypeEnum / menuStatusEnum 把 model 侧的裸名（"CATALOG" / "ON"）翻成 proto
// 枚举。**不能直接查 *_value 表**：proto 枚举名带前缀（TYPE_CATALOG、STATUS_ON），
// 而 model 与写入路径（gin 的 menuTypeString / menuStatusString）用的是去掉前缀
// 的裸名。2026-12-14 实测：直接查表全部 miss，于是 type/status 恒为 0 → protojson
// 省略该字段，前端（以及任何按 OpenAPI 契约读的客户端）看到的菜单节点完全没有
// 类型与状态。校验由 TestMenuToPB_TypeStatusFromBareNames 钉住。
func menuTypeEnum(s string) menuv1.Menu_Type {
	if v, ok := menuv1.Menu_Type_value[s]; ok {
		return menuv1.Menu_Type(v)
	}
	if v, ok := menuv1.Menu_Type_value["TYPE_"+s]; ok {
		return menuv1.Menu_Type(v)
	}
	return menuv1.Menu_TYPE_UNSPECIFIED
}

func menuStatusEnum(s string) menuv1.Menu_Status {
	if v, ok := menuv1.Menu_Status_value[s]; ok {
		return menuv1.Menu_Status(v)
	}
	if v, ok := menuv1.Menu_Status_value["STATUS_"+s]; ok {
		return menuv1.Menu_Status(v)
	}
	return menuv1.Menu_STATUS_UNSPECIFIED
}

// MenuToPBTree 菜单 model → proto（含 children 递归）。
func MenuToPBTree(m *authmodel.Menu) *menuv1.Menu {
	pb := MenuToPB(m)
	for _, ch := range m.Children {
		pb.Children = append(pb.Children, MenuToPBTree(ch))
	}
	return pb
}

// DictTypeToPB 字典类型 model → proto。
func DictTypeToPB(t *authmodel.DictType) *dictv1.DictType {
	return &dictv1.DictType{
		Id:        t.ID,
		TypeName:  t.TypeName,
		SortOrder: t.SortOrder,
		Enabled:   t.Enabled,
		Remark:    t.Remark,
		CreatedAt: timestamppb.New(t.CreatedAt),
		UpdatedAt: timestamppb.New(t.UpdatedAt),
	}
}

// DictEntryToPB 字典项 model → proto。
func DictEntryToPB(e *authmodel.DictEntry) *dictv1.DictEntry {
	return &dictv1.DictEntry{
		Id:        e.ID,
		TypeCode:  e.TypeCode,
		Value:     e.Value,
		Label:     e.Label,
		Numeric:   e.Numeric,
		SortOrder: e.SortOrder,
		Enabled:   e.Enabled,
		Remark:    e.Remark,
		CreatedAt: timestamppb.New(e.CreatedAt),
		UpdatedAt: timestamppb.New(e.UpdatedAt),
	}
}

// LanguageToPB 语言 model → proto（零值时间不产出 Timestamp）。
//
// 注：**仅 gin 侧有该函数**——gRPC 侧未实现 LanguageService（`handler/grpc/`
// 无 language.go，`main.go` 的 registerGRPC 也未注册），故无 grpc 副本可合并。
func LanguageToPB(m *authmodel.Language) *dictv1.Language {
	pb := &dictv1.Language{
		Id:           m.ID,
		LanguageName: m.LanguageName,
		NativeName:   m.NativeName,
		IsDefault:    m.IsDefault,
		IsEnabled:    m.IsEnabled,
		SortOrder:    m.SortOrder,
	}
	if !m.CreatedAt.IsZero() {
		pb.CreatedAt = timestamppb.New(m.CreatedAt)
	}
	if !m.UpdatedAt.IsZero() {
		pb.UpdatedAt = timestamppb.New(m.UpdatedAt)
	}
	return pb
}

// PermissionToPB 权限 model → proto（MenuIDs CSV 拆为 repeated）。
//
// gin 侧与 grpc 侧此前各有一份同算法不同名的 CSV 拆分函数，此处统一为 splitCSV。
func PermissionToPB(p *authmodel.Permission) *permissionv1.Permission {
	pb := &permissionv1.Permission{
		Id:        p.ID,
		Name:      p.Name,
		Remark:    p.Remark,
		CreatedAt: timestamppb.New(p.CreatedAt),
		UpdatedAt: timestamppb.New(p.UpdatedAt),
	}
	pb.MenuIds = append(pb.MenuIds, splitCSV(p.MenuIDs)...)
	return pb
}

// RolePolicyToPB 角色策略 model → proto。
func RolePolicyToPB(p *authmodel.RolePolicy) *permissionv1.RolePolicy {
	return &permissionv1.RolePolicy{
		Id:     p.ID,
		Role:   p.Role,
		Object: p.Object,
		Action: p.Action,
	}
}

// AuditRecordToPB 审计记录 model → proto（自增 ID 字符串化；纳秒时间 → Timestamp）。
func AuditRecordToPB(m *authmodel.AuditRecord) *auditv1.AuditRecord {
	return &auditv1.AuditRecord{
		Id:        strconv.FormatUint(uint64(m.ID), 10),
		TenantId:  m.TenantID,
		Category:  m.Category,
		Subject:   m.Subject,
		Object:    m.Object,
		Action:    m.Action,
		Result:    m.Result,
		Error:     m.Error,
		IpAddress: m.IPAddress,
		UserAgent: m.UserAgent,
		RequestId: m.RequestID,
		TraceId:   m.TraceID,
		// 五类差异字段（各分类按需非空）。
		HttpMethod:   m.HTTPMethod,
		Path:         m.Path,
		StatusCode:   m.StatusCode,
		LatencyMs:    m.LatencyMs,
		TableName:    m.TableName,
		DataSource:   m.DataSource,
		DbUser:       m.DBUser,
		SqlText:      m.SQLText,
		AffectedRows: m.AffectedRows,
		TargetType:   m.TargetType,
		TargetId:     m.TargetID,
		OldValue:     m.OldValue,
		NewValue:     m.NewValue,
		SessionId:    m.SessionID,
		MfaStatus:    m.MFAStatus,
		Time:         timestamppb.New(time.Unix(0, m.Time)),
	}
}

// FileToPB 文件元数据 model → proto。
func FileToPB(m *authmodel.File) *filev1.File {
	return &filev1.File{
		Id:            m.ID,
		Provider:      m.Provider,
		BucketName:    m.BucketName,
		SaveFileName:  m.SaveFileName,
		FileDirectory: m.FileDirectory,
		FileName:      m.FileName,
		Extension:     m.Extension,
		ContentHash:   m.ContentHash,
		Size:          uint32(m.Size),
		LinkUrl:       m.LinkUrl,
		MimeType:      m.MimeType,
		CreatedBy:     m.CreatedBy,
		CreatedAt:     timestamppb.New(m.CreatedAt),
		UpdatedAt:     timestamppb.New(m.UpdatedAt),
	}
}

// splitCSV 逗号分隔串 → 切片（空串返回 nil）。
// 收敛自 gin 的 splitCSVStrings 与 grpc 的 splitPermissionCSV（同算法）。
func splitCSV(s string) []string {
	if s == "" {
		return nil
	}
	var out []string
	start := 0
	for i := 0; i <= len(s); i++ {
		if i == len(s) || s[i] == ',' {
			if seg := s[start:i]; seg != "" {
				out = append(out, seg)
			}
			start = i + 1
		}
	}
	return out
}
