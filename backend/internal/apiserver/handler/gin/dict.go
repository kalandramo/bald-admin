package gin

// dict.go 字典管理 REST service 实现。REST 面由 gen domain 从 proto 的
// google.api.http 注解派生（handler/gin/dict.bind.gen.go 的 BindDictType /
// BindDictEntry 接口），本文件只提供接口实现：protovalidate 校验 + biz 调用
// + proto 响应构造，错误经 mapBizErr 统一映射（与 gRPC 面 notFoundOr 同闸门）。
//
// 路由/绑定/编解码归生成物（注解是唯一真相源）；本文件不含任何 gin 路由
// 注册代码——挂载见 mount.go 的 MountDictServices，域声明在 domains/dictd。
//
// REST 路径用单数段（/v1/dict_type、/v1/dict_entry），与 gRPC
// DefaultGRPCObject("DictTypeService/...")="dict_type"、"dict_entry" 同源——
// casbin 策略单写即覆盖双协议。

import (
	"context"

	dictv1 "github.com/kalandramo/bald-admin/api/gen/go/dict/v1"
	dictbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/dict"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// dictService 实现 DictTypeService + DictEntryService 两个 REST 接口
// （双 service 共用同一 dict biz，与 gRPC 面 NewDictTypeServer/NewDictEntryServer
// 同一取用形状）。
type dictService struct {
	biz *dictbiz.Biz
}

// NewDictService 构造 dict 域 REST service 实现。
func NewDictService(biz *dictbiz.Biz) *dictService {
	return &dictService{biz: biz}
}

// —— DictTypeService（/v1/dict_type）——

func (s *dictService) CreateDictType(ctx context.Context, req *dictv1.CreateDictTypeRequest) (*dictv1.CreateDictTypeResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	t, err := s.biz.CreateType(ctx, req.GetId(), req.GetTypeName(), req.GetSortOrder(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 业务键冲突→409、内部→500
	}
	return &dictv1.CreateDictTypeResponse{DictType: convert.DictTypeToPB(t)}, nil
}

func (s *dictService) UpdateDictType(ctx context.Context, req *dictv1.UpdateDictTypeRequest) (*dictv1.UpdateDictTypeResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	// 空值字段不改；sort_order/enabled 用显式 *_set 位（0/false 是合法值）。
	t, err := s.biz.UpdateType(ctx, req.GetId(),
		req.GetTypeName(), req.GetSortOrder(), req.GetSortOrderSet(),
		req.GetEnabled(), req.GetEnabledSet(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.UpdateDictTypeResponse{DictType: convert.DictTypeToPB(t)}, nil
}

func (s *dictService) DeleteDictType(ctx context.Context, req *dictv1.DeleteDictTypeRequest) (*dictv1.DeleteDictTypeResponse, error) {
	deleted, err := s.biz.DeleteType(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、级联/内部→500
	}
	if deleted == 0 {
		return nil, notFound("dict/type_not_found", "dict type not found")
	}
	return &dictv1.DeleteDictTypeResponse{Deleted: req.GetId()}, nil
}

func (s *dictService) GetDictType(ctx context.Context, req *dictv1.GetDictTypeRequest) (*dictv1.GetDictTypeResponse, error) {
	t, err := s.biz.GetType(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.GetDictTypeResponse{DictType: convert.DictTypeToPB(t)}, nil
}

func (s *dictService) ListDictTypes(ctx context.Context, _ *dictv1.ListDictTypesRequest) (*dictv1.ListDictTypesResponse, error) {
	ts, total, err := s.biz.ListTypes(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*dictv1.DictType, 0, len(ts))
	for _, t := range ts {
		items = append(items, convert.DictTypeToPB(t))
	}
	return &dictv1.ListDictTypesResponse{Items: items, Total: uint32(total)}, nil
}

// —— DictEntryService（/v1/dict_entry）——

func (s *dictService) CreateDictEntry(ctx context.Context, req *dictv1.CreateDictEntryRequest) (*dictv1.CreateDictEntryResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	e, err := s.biz.CreateEntry(ctx, req.GetTypeCode(), req.GetValue(),
		req.GetLabel(), req.Numeric, req.GetSortOrder(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 类型不存在→404、业务键冲突→409
	}
	return &dictv1.CreateDictEntryResponse{DictEntry: convert.DictEntryToPB(e)}, nil
}

func (s *dictService) UpdateDictEntry(ctx context.Context, req *dictv1.UpdateDictEntryRequest) (*dictv1.UpdateDictEntryResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	// numeric 用 numeric_set 位区分「改回空值」与「不改」。
	e, err := s.biz.UpdateEntry(ctx, req.GetId(),
		req.GetLabel(), req.Numeric, req.GetNumericSet(),
		req.GetSortOrder(), req.GetSortOrderSet(),
		req.GetEnabled(), req.GetEnabledSet(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.UpdateDictEntryResponse{DictEntry: convert.DictEntryToPB(e)}, nil
}

func (s *dictService) DeleteDictEntry(ctx context.Context, req *dictv1.DeleteDictEntryRequest) (*dictv1.DeleteDictEntryResponse, error) {
	ok, err := s.biz.DeleteEntry(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	if !ok {
		return nil, notFound("dict/entry_not_found", "dict entry not found")
	}
	return &dictv1.DeleteDictEntryResponse{Deleted: req.GetId()}, nil
}

func (s *dictService) GetDictEntry(ctx context.Context, req *dictv1.GetDictEntryRequest) (*dictv1.GetDictEntryResponse, error) {
	e, err := s.biz.GetEntry(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.GetDictEntryResponse{DictEntry: convert.DictEntryToPB(e)}, nil
}

func (s *dictService) ListDictEntries(ctx context.Context, req *dictv1.ListDictEntriesRequest) (*dictv1.ListDictEntriesResponse, error) {
	es, total, err := s.biz.ListEntries(ctx, req.GetTypeCode())
	if err != nil {
		return nil, mapBizErr(err) // 类型不存在→404、内部→500（此前一刀切折叠 404）
	}
	items := make([]*dictv1.DictEntry, 0, len(es))
	for _, e := range es {
		items = append(items, convert.DictEntryToPB(e))
	}
	return &dictv1.ListDictEntriesResponse{Items: items, Total: uint32(total)}, nil
}
