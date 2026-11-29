package gin

// audit.go 审计日志查询 REST service 实现（接口由 gen domain 从 audit.proto
// 派生，见 audit.bind.gen.go）。只读接口（list/get），admin 专属——伪造审计
// 记录违背审计不可抵赖语义，本服务不提供写入。
//
// 分页：生成绑定把 query（paging.page_size / paging.token 等 gateway 约定
// 点号参数）装进 req.Paging，impl 经 pagingOf 规范化（PageSize 有值补 Page=1，
// 与原 pagingFromQuery 行为契约一致；扁平别名 page_size 等不再支持）。

import (
	"context"

	auditv1 "github.com/kalandramo/bald-admin/api/gen/go/audit/v1"
	auditbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/auditlog"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// auditService 实现 AuditService REST 接口。
type auditService struct {
	biz *auditbiz.Biz
}

// NewAuditService 构造 audit 域 REST service 实现。
func NewAuditService(biz *auditbiz.Biz) *auditService {
	return &auditService{biz: biz}
}

func (s *auditService) ListAuditRecords(ctx context.Context, req *auditv1.ListAuditRecordsRequest) (*auditv1.ListAuditRecordsResponse, error) {
	res, err := s.biz.List(ctx, auditbiz.ListFilter{
		Category: req.GetCategory(),
		Subject:  req.GetSubject(),
		Object:   req.GetObject(),
		Action:   req.GetAction(),
		Result:   req.GetResult(),
		IP:       req.GetIp(),
	}, pagingOf(req.GetPaging()))
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*auditv1.AuditRecord, 0, len(res.Items))
	for _, r := range res.Items {
		items = append(items, convert.AuditRecordToPB(r))
	}
	// 分页元数据由 biz 侧 ListWithPaging 填充（total/next_token 等）。
	return &auditv1.ListAuditRecordsResponse{
		Items: items,
		Meta:  res.Meta,
	}, nil
}

func (s *auditService) GetAuditRecord(ctx context.Context, req *auditv1.GetAuditRecordRequest) (*auditv1.GetAuditRecordResponse, error) {
	m, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &auditv1.GetAuditRecordResponse{Record: convert.AuditRecordToPB(m)}, nil
}
