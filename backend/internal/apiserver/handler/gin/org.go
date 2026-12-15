package gin

// org.go 组织架构域 REST service 实现（接口由 gen domain 从
// identity/org_unit.proto + identity/position.proto 派生，见 org.bind.gen.go）。
//
// 双 service（OrgUnitService + PositionService）共用同一 org biz——与 gRPC 面
// NewOrgUnitServer/NewPositionServer 同一取用形状。
//
// 要点：
//   - 租户从 ctx claims 取（认证中间件产物），与 gRPC 面同一取用方式；
//   - 分页：生成绑定把 query（paging.page_size 等 gateway 约定点号参数）装进
//     req.Paging，impl 经 pagingOf 规范化（PageSize 有值补 Page=1，对齐
//     detectStrategy 优先级——原 pagingFromQuery 的行为契约）。扁平别名
//     （page_size 等）不再支持——一套参数名以 gateway 约定为准；
//   - org-units 列表 = **根节点分页**（children 由懒加载 rpc 承载），
//     meta.total = 根节点总数（非全量节点数，见 proto 头注）。

import (
	"context"

	storev1 "github.com/kalandramo/bald/bconf/gen/go/bald/store/v1"

	identityv1 "github.com/kalandramo/bald-admin/api/gen/go/identity/v1"
	orgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/org"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"

	"github.com/kalandramo/bald/authn"
)

// orgService 实现 OrgUnitService + PositionService 两个 REST 接口。
type orgService struct {
	biz *orgbiz.Biz
}

// NewOrgService 构造 org 域 REST service 实现。
func NewOrgService(biz *orgbiz.Biz) *orgService {
	return &orgService{biz: biz}
}

// tenantID 从 ctx 取当前租户（认证中间件注入的 claims；未认证态为空串，
// 由 authn/authz 中间件在上游拦截）。
func tenantID(ctx context.Context) string {
	if claims := authn.AuthClaimsFromContext(ctx); claims != nil {
		return claims.TenantID
	}
	return ""
}

// pagingOf 规范化生成绑定装好的分页参数：给 PageSize 而未给 Page 时补
// Page=1（store.detectStrategy 优先级：NoPaging > Token > Page > Offset > 默认
// 页码——原 pagingFromQuery 的行为契约，语义不变）。
func pagingOf(p *storev1.PagingRequest) *storev1.PagingRequest {
	if p == nil {
		return nil
	}
	if p.GetPageSize() > 0 && p.GetPage() == 0 {
		p.Page = uint32Ptr(1)
	}
	return p
}

// ---- OrgUnitService（/v1/org-units）----

func (s *orgService) CreateOrgUnit(ctx context.Context, req *identityv1.CreateOrgUnitRequest) (*identityv1.CreateOrgUnitResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	m, err := s.biz.CreateOrgUnit(ctx, tenantID(ctx), orgbiz.OrgUnit{
		Code: req.GetCode(), Name: req.GetName(),
		Type: req.GetType().String(), ParentID: req.GetParentId(),
		Status: req.GetStatus().String(), SortOrder: req.GetSortOrder(),
		LeaderID: req.GetLeaderId(), Remark: req.GetRemark(),
		Description: req.GetDescription(),
	})
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.CreateOrgUnitResponse{OrgUnit: convert.OrgUnitToPB(m)}, nil
}

func (s *orgService) ListOrgUnits(ctx context.Context, req *identityv1.ListOrgUnitsRequest) (*identityv1.ListOrgUnitsResponse, error) {
	items, meta, err := s.biz.ListOrgUnits(ctx, pagingOf(req.GetPaging()))
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*identityv1.OrgUnit, 0, len(items))
	for _, n := range items {
		out = append(out, convert.OrgUnitToPB(n))
	}
	return &identityv1.ListOrgUnitsResponse{Items: out, Meta: meta}, nil
}

func (s *orgService) ListOrgUnitChildren(ctx context.Context, req *identityv1.ListOrgUnitChildrenRequest) (*identityv1.ListOrgUnitChildrenResponse, error) {
	// 懒加载：展开节点时拉取其直接子节点（el-table lazy/load），不递归。
	items, meta, err := s.biz.ListOrgUnitChildren(ctx, tenantID(ctx), req.GetCode(), pagingOf(req.GetPaging()))
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*identityv1.OrgUnit, 0, len(items))
	for _, n := range items {
		out = append(out, convert.OrgUnitToPB(n))
	}
	return &identityv1.ListOrgUnitChildrenResponse{Items: out, Meta: meta}, nil
}

func (s *orgService) CountOrgUnits(ctx context.Context, _ *identityv1.CountOrgUnitsRequest) (*identityv1.CountOrgUnitsResponse, error) {
	n, err := s.biz.CountOrgUnits(ctx, tenantID(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.CountOrgUnitsResponse{Total: uint32(n)}, nil
}

func (s *orgService) GetOrgUnit(ctx context.Context, req *identityv1.GetOrgUnitRequest) (*identityv1.GetOrgUnitResponse, error) {
	m, err := s.biz.GetOrgUnit(ctx, tenantID(ctx), req.GetCode())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &identityv1.GetOrgUnitResponse{OrgUnit: convert.OrgUnitToPB(m)}, nil
}

func (s *orgService) UpdateOrgUnit(ctx context.Context, req *identityv1.UpdateOrgUnitRequest) (*identityv1.UpdateOrgUnitResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	in := orgbiz.OrgUnit{
		Name: req.GetName(), ParentID: req.GetParentId(),
		LeaderID: req.GetLeaderId(), Remark: req.GetRemark(),
		Description: req.GetDescription(),
	}
	// 枚举零值 = 未指定 → 不改（proto3 无「显式 null」语义）。
	if req.GetType() != identityv1.OrgUnit_TYPE_UNSPECIFIED {
		in.Type = req.GetType().String()
	}
	if req.GetStatus() != identityv1.OrgUnit_STATUS_UNSPECIFIED {
		in.Status = req.GetStatus().String()
	}
	if req.GetSortOrderSet() {
		in.SortOrder = req.GetSortOrder()
	}
	if err := s.biz.UpdateOrgUnit(ctx, tenantID(ctx), req.GetCode(), in); err != nil {
		return nil, mapBizErr(err) // 校验→400、环→400、内部→500
	}
	m, err := s.biz.GetOrgUnit(ctx, tenantID(ctx), req.GetCode())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.UpdateOrgUnitResponse{OrgUnit: convert.OrgUnitToPB(m)}, nil
}

func (s *orgService) DeleteOrgUnit(ctx context.Context, req *identityv1.DeleteOrgUnitRequest) (*identityv1.DeleteOrgUnitResponse, error) {
	if err := s.biz.DeleteOrgUnit(ctx, tenantID(ctx), req.GetCode()); err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.DeleteOrgUnitResponse{Deleted: req.GetCode()}, nil
}

func (s *orgService) BatchCreateOrgUnits(ctx context.Context, req *identityv1.BatchCreateOrgUnitsRequest) (*identityv1.BatchCreateOrgUnitsResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	ins := make([]orgbiz.OrgUnit, 0, len(req.GetItems()))
	for _, it := range req.GetItems() {
		ins = append(ins, orgbiz.OrgUnit{
			Code: it.GetCode(), Name: it.GetName(),
			Type: it.GetType().String(), ParentID: it.GetParentId(),
			Status: it.GetStatus().String(), SortOrder: it.GetSortOrder(),
			LeaderID: it.GetLeaderId(), Remark: it.GetRemark(),
			Description: it.GetDescription(),
		})
	}
	created, failed := s.biz.BatchCreateOrgUnits(ctx, tenantID(ctx), ins)
	createdCodes := make([]string, 0, len(created))
	for _, m := range created {
		createdCodes = append(createdCodes, m.Code)
	}
	return &identityv1.BatchCreateOrgUnitsResponse{Created: createdCodes, Failed: failed}, nil
}

// ---- PositionService（/v1/positions）----

func (s *orgService) CreatePosition(ctx context.Context, req *identityv1.CreatePositionRequest) (*identityv1.CreatePositionResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	m, err := s.biz.CreatePosition(ctx, tenantID(ctx), positionFromCreate(req))
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.CreatePositionResponse{Position: convert.PositionToPB(m)}, nil
}

func (s *orgService) ListPositions(ctx context.Context, _ *identityv1.ListPositionsRequest) (*identityv1.ListPositionsResponse, error) {
	items, err := s.biz.ListPositions(ctx, tenantID(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*identityv1.Position, 0, len(items))
	for _, m := range items {
		out = append(out, convert.PositionToPB(m))
	}
	return &identityv1.ListPositionsResponse{Items: out, Total: uint32(len(out))}, nil
}

func (s *orgService) CountPositions(ctx context.Context, _ *identityv1.CountPositionsRequest) (*identityv1.CountPositionsResponse, error) {
	n, err := s.biz.CountPositions(ctx, tenantID(ctx))
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.CountPositionsResponse{Total: uint32(n)}, nil
}

func (s *orgService) GetPosition(ctx context.Context, req *identityv1.GetPositionRequest) (*identityv1.GetPositionResponse, error) {
	m, err := s.biz.GetPosition(ctx, tenantID(ctx), req.GetCode())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.GetPositionResponse{Position: convert.PositionToPB(m)}, nil
}

func (s *orgService) UpdatePosition(ctx context.Context, req *identityv1.UpdatePositionRequest) (*identityv1.UpdatePositionResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	in := orgbiz.Position{
		Name: req.GetName(), Remark: req.GetRemark(),
		Description: req.GetDescription(), JobFamily: req.GetJobFamily(),
		JobGrade: req.GetJobGrade(), OrgUnitID: req.GetOrgUnitId(),
		ReportsToPositionID: req.GetReportsToPositionId(),
	}
	if req.GetType() != identityv1.Position_TYPE_UNSPECIFIED {
		in.Type = req.GetType().String()
	}
	if req.GetStatus() != identityv1.Position_STATUS_UNSPECIFIED {
		in.Status = req.GetStatus().String()
	}
	// set 位必须**传下去**：只赋值不传标志时，biz 的「> 0」判断会把 0 丢掉
	// （2026-12-15 实测的静默失效，见 orgbiz.Position 的字段注释）。
	if req.GetHeadcountSet() {
		in.Headcount, in.HeadcountSet = req.GetHeadcount(), true
	}
	if req.GetSortOrderSet() {
		in.SortOrder, in.SortOrderSet = req.GetSortOrder(), true
	}
	if req.GetLevelSet() {
		in.Level, in.LevelSet = req.GetLevel(), true
	}
	if req.GetIsKeyPositionSet() {
		in.IsKeyPosition, in.IsKeyPositionSet = req.GetIsKeyPosition(), true
	}
	if err := s.biz.UpdatePosition(ctx, tenantID(ctx), req.GetCode(), in); err != nil {
		return nil, mapBizErr(err)
	}
	m, err := s.biz.GetPosition(ctx, tenantID(ctx), req.GetCode())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.UpdatePositionResponse{Position: convert.PositionToPB(m)}, nil
}

func (s *orgService) DeletePosition(ctx context.Context, req *identityv1.DeletePositionRequest) (*identityv1.DeletePositionResponse, error) {
	if err := s.biz.DeletePosition(ctx, tenantID(ctx), req.GetCode()); err != nil {
		return nil, mapBizErr(err)
	}
	return &identityv1.DeletePositionResponse{Deleted: req.GetCode()}, nil
}

func (s *orgService) BatchCreatePositions(ctx context.Context, req *identityv1.BatchCreatePositionsRequest) (*identityv1.BatchCreatePositionsResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	ins := make([]orgbiz.Position, 0, len(req.GetItems()))
	for _, it := range req.GetItems() {
		ins = append(ins, orgbiz.Position{
			Code: it.GetCode(), Name: it.GetName(),
			Headcount: it.GetHeadcount(), SortOrder: it.GetSortOrder(),
			Status: it.GetStatus().String(), Type: it.GetType().String(),
			Remark: it.GetRemark(), Description: it.GetDescription(),
			JobFamily: it.GetJobFamily(), JobGrade: it.GetJobGrade(),
			Level: it.GetLevel(), IsKeyPosition: it.GetIsKeyPosition(),
			OrgUnitID: it.GetOrgUnitId(), ReportsToPositionID: it.GetReportsToPositionId(),
		})
	}
	created, failed := s.biz.BatchCreatePositions(ctx, tenantID(ctx), ins)
	createdCodes := make([]string, 0, len(created))
	for _, m := range created {
		createdCodes = append(createdCodes, m.Code)
	}
	return &identityv1.BatchCreatePositionsResponse{Created: createdCodes, Failed: failed}, nil
}

// positionFromCreate 把 CreatePositionRequest 转为 biz 入参。
func positionFromCreate(req *identityv1.CreatePositionRequest) orgbiz.Position {
	in := orgbiz.Position{
		Code: req.GetCode(), Name: req.GetName(),
		Headcount: req.GetHeadcount(), SortOrder: req.GetSortOrder(),
		Status: req.GetStatus().String(), Type: req.GetType().String(),
		Remark: req.GetRemark(), Description: req.GetDescription(),
		JobFamily: req.GetJobFamily(), JobGrade: req.GetJobGrade(),
		Level: req.GetLevel(), IsKeyPosition: req.GetIsKeyPosition(),
		OrgUnitID: req.GetOrgUnitId(), ReportsToPositionID: req.GetReportsToPositionId(),
	}
	if ts := req.GetStartAt(); ts != nil {
		t := ts.AsTime()
		in.StartAt = &t
	}
	return in
}

func uint32Ptr(v uint32) *uint32 { return &v }

var _ = authmodel.OrgUnit{} // 保持 model 引用（转换层依赖其字段语义）
