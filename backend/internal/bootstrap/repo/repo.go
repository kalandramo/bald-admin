// Package repo 定义本应用的仓储聚合与构造（S4 从 bootstrap 拆出：
// bootstrap 只保留 `type Repositories = repo.Repositories` 别名）。
//
// 所有权链不变：InitBridges 建立 → 装配根持有 → 构造期注入 biz。
package repo

import (
	"strconv"

	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/pkg/store"
	"gorm.io/gorm"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

// Repositories 聚合 InitBridges 建立的业务仓储（，建议二）。
//
// 为什么不再用 26 个包级变量：包级 var 让「装配根」与「biz」都反向读取本包的
// 全局态——装配时机一变（构造期 vs 运行期）就产生「读到 nil」的时序耦合，测试
// 也无法并行（共享全局）。聚合为显式返回值后，仓储的所有权一望而知：
// InitBridges 建立 → 装配根持有 → 构造期注入 biz。
//
// 字段命名去 Store 后缀（repos.User 而非 repos.UserStore）——调用点已有变量名
// 表达类型语境，避免 stutter。
type Repositories struct {
	User       *store.Store[authmodel.User]
	Role       *store.Store[authmodel.Role]
	Secret     *store.Store[authmodel.Secret]
	Tenant     *store.Store[authmodel.Tenant]
	Menu       *store.Store[authmodel.Menu]       // 菜单树
	Permission *store.Store[authmodel.Permission] // 权限点注册表
	RolePolicy *store.Store[authmodel.RolePolicy] // casbin p 行数据化（策略装载真源）
	DictType   *store.Store[authmodel.DictType]
	DictEntry  *store.Store[authmodel.DictEntry]
	// 语言仓储（；平台级数据，无租户维度）。
	Language *store.Store[authmodel.Language]
	// 文件元数据仓储（MinIO 对象经 MinioStorage 桥接，元数据落本库）。
	File *store.Store[authmodel.File]
	// 审计日志仓储（查询面；写路径经 security/audit.StoreAuditor 落库，
	// 同表双通道：写走审计后端、读走本仓储）。
	Audit *store.Store[authmodel.AuditRecord]
	// 用户 MFA 因子仓储。
	MFAFactor *store.Store[authmodel.UserMFAFactor]
	// 用户凭证仓储。
	Credential *store.Store[authmodel.UserCredential]
	// 登录策略仓储。
	LoginPolicy *store.Store[authmodel.LoginPolicy]
	// 组织单元仓储（，树形）。
	OrgUnit *store.Store[authmodel.OrgUnit]
	// 职位仓储。
	Position *store.Store[authmodel.Position]
	// 任务定义仓储。
	Task *store.Store[authmodel.Task]
	// 套餐三件套。
	Plan       *store.Store[authmodel.Plan]
	PlanModule *store.Store[authmodel.PlanModule]
	PlanQuota  *store.Store[authmodel.PlanQuota]
	// 权限组与策略评估日志。
	PermGroup     *store.Store[authmodel.PermissionGroup]
	PolicyEvalLog *store.Store[authmodel.PolicyEvaluationLog]
	// 站内消息三表。
	Message         *store.Store[authmodel.InternalMessage]
	MessageCategory *store.Store[authmodel.InternalMessageCategory]
	Recipient       *store.Store[authmodel.InternalMessageRecipient]
}

// New 基于已打开的 gorm 连接构造全部仓储（键提取/分页配置逐字段沿袭
// bootstrap.InitBridges 原构造块，行为不变）。
func New(db *gorm.DB) *Repositories {
	return &Repositories{
		User:       store.NewStore[authmodel.User](baldgorm.NewGormProvider(db, func(u *authmodel.User) string { return u.ID })),
		Role:       store.NewStore[authmodel.Role](baldgorm.NewGormProvider(db, func(r *authmodel.Role) string { return r.ID }), store.WithPlatformLevel[authmodel.Role]()),
		Secret:     store.NewStore[authmodel.Secret](baldgorm.NewGormProvider(db, func(s *authmodel.Secret) string { return s.ID })),
		Tenant:     store.NewStore[authmodel.Tenant](baldgorm.NewGormProvider(db, func(t *authmodel.Tenant) string { return t.ID }), store.WithPlatformLevel[authmodel.Tenant]()),
		Menu:       store.NewStore[authmodel.Menu](baldgorm.NewGormProvider(db, func(m *authmodel.Menu) string { return m.ID }), store.WithPlatformLevel[authmodel.Menu]()),
		Permission: store.NewStore[authmodel.Permission](baldgorm.NewGormProvider(db, func(p *authmodel.Permission) string { return p.ID }), store.WithPlatformLevel[authmodel.Permission]()),
		RolePolicy: store.NewStore[authmodel.RolePolicy](baldgorm.NewGormProvider(db,
			func(p *authmodel.RolePolicy) string { return p.ID }), store.WithPlatformLevel[authmodel.RolePolicy]()),
		DictType:  store.NewStore[authmodel.DictType](baldgorm.NewGormProvider(db, func(t *authmodel.DictType) string { return t.ID })),
		DictEntry: store.NewStore[authmodel.DictEntry](baldgorm.NewGormProvider(db, func(e *authmodel.DictEntry) string { return e.ID })),
		Language:  store.NewStore[authmodel.Language](baldgorm.NewGormProvider(db, func(l *authmodel.Language) string { return l.ID }), store.WithPlatformLevel[authmodel.Language]()),
		File:      store.NewStore[authmodel.File](baldgorm.NewGormProvider(db, func(f *authmodel.File) string { return f.ID })),
		// 审计查询仓储（自增主键）。分页走
		// ListWithPaging，页大小经 WithPageSize/WithMaxPageSize 配置——
		// 保持原 auditlog 业务常量 50/200（审计记录量大，防大结果集拖垮查询；
		// 框架默认 10/100 会让每页从 50 掉到 10，是行为回退）。
		// 注意：租户隔离由 translate→mergeTenant 自动注入（本域原为跨租户全量，
		// 现为仅本租户可见，见 biz/v1/auditlog 包注释）。
		Audit: store.NewStore[authmodel.AuditRecord](baldgorm.NewGormProvider(db, func(r *authmodel.AuditRecord) string {
			return strconv.FormatUint(uint64(r.ID), 10)
		}), store.WithPageSize[authmodel.AuditRecord](50), store.WithMaxPageSize[authmodel.AuditRecord](200)),
		// MFA 因子仓储（业务键主键，同 RolePolicy 范式）。
		MFAFactor: store.NewStore[authmodel.UserMFAFactor](baldgorm.NewGormProvider(db,
			func(f *authmodel.UserMFAFactor) string { return f.ID })),
		// 凭证 + 登录策略仓储（业务键主键）。
		Credential: store.NewStore[authmodel.UserCredential](baldgorm.NewGormProvider(db,
			func(c *authmodel.UserCredential) string { return c.ID })),
		LoginPolicy: store.NewStore[authmodel.LoginPolicy](baldgorm.NewGormProvider(db,
			func(p *authmodel.LoginPolicy) string { return p.ID })),
		// 组织单元（树）+ 职位仓储。
		OrgUnit: store.NewStore[authmodel.OrgUnit](baldgorm.NewGormProvider(db,
			func(o *authmodel.OrgUnit) string { return o.ID })),
		Position: store.NewStore[authmodel.Position](baldgorm.NewGormProvider(db,
			func(p *authmodel.Position) string { return p.ID })),
		// 任务定义仓储。
		Task: store.NewStore[authmodel.Task](baldgorm.NewGormProvider(db,
			func(t *authmodel.Task) string { return t.ID })),
		// 站内消息三表。
		Message: store.NewStore[authmodel.InternalMessage](baldgorm.NewGormProvider(db,
			func(m *authmodel.InternalMessage) string { return m.ID })),
		MessageCategory: store.NewStore[authmodel.InternalMessageCategory](baldgorm.NewGormProvider(db,
			func(c *authmodel.InternalMessageCategory) string { return c.ID })),
		Recipient: store.NewStore[authmodel.InternalMessageRecipient](baldgorm.NewGormProvider(db,
			func(r *authmodel.InternalMessageRecipient) string { return r.ID })),
		// 权限组 + 策略评估日志。
		PermGroup: store.NewStore[authmodel.PermissionGroup](baldgorm.NewGormProvider(db,
			func(g *authmodel.PermissionGroup) string { return g.ID })),
		PolicyEvalLog: store.NewStore[authmodel.PolicyEvaluationLog](baldgorm.NewGormProvider(db,
			func(l *authmodel.PolicyEvaluationLog) string { return l.ID })),
		// 套餐三件套。
		Plan: store.NewStore[authmodel.Plan](baldgorm.NewGormProvider(db,
			func(p *authmodel.Plan) string { return p.ID })),
		PlanModule: store.NewStore[authmodel.PlanModule](baldgorm.NewGormProvider(db,
			func(m *authmodel.PlanModule) string { return m.ID })),
		PlanQuota: store.NewStore[authmodel.PlanQuota](baldgorm.NewGormProvider(db,
			func(q *authmodel.PlanQuota) string { return q.ID })),
	}
}
