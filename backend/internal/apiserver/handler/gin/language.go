package gin

// language.go 语言管理 REST service 实现（接口由 gen domain 从 language.proto
// 派生，见 language.bind.gen.go）。REST 路径用单数段（/v1/language），与 gRPC
// DefaultGRPCObject("LanguageService/...")="language" 同源——casbin 策略单写
// 即覆盖双协议。

import (
	"context"

	dictv1 "github.com/kalandramo/bald-admin/api/gen/go/dict/v1"
	langbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/language"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// languageService 实现 LanguageService REST 接口。
type languageService struct {
	biz *langbiz.Biz
}

// NewLanguageService 构造 language 域 REST service 实现。
func NewLanguageService(biz *langbiz.Biz) *languageService {
	return &languageService{biz: biz}
}

func (s *languageService) ListLanguages(ctx context.Context, req *dictv1.ListLanguagesRequest) (*dictv1.ListLanguagesResponse, error) {
	items, total, err := s.biz.List(ctx, req.GetEnabledOnly())
	if err != nil {
		return nil, mapBizErr(err)
	}
	out := make([]*dictv1.Language, 0, len(items))
	for _, m := range items {
		out = append(out, convert.LanguageToPB(m))
	}
	return &dictv1.ListLanguagesResponse{Items: out, Total: uint32(total)}, nil
}

func (s *languageService) CountLanguages(ctx context.Context, _ *dictv1.CountLanguagesRequest) (*dictv1.CountLanguagesResponse, error) {
	n, err := s.biz.Count(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &dictv1.CountLanguagesResponse{Count: uint32(n)}, nil
}

func (s *languageService) GetLanguage(ctx context.Context, req *dictv1.GetLanguageRequest) (*dictv1.GetLanguageResponse, error) {
	m, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.GetLanguageResponse{Language: convert.LanguageToPB(m)}, nil
}

func (s *languageService) CreateLanguage(ctx context.Context, req *dictv1.CreateLanguageRequest) (*dictv1.CreateLanguageResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	m, err := s.biz.Create(ctx, langbiz.Language{
		ID: req.GetId(), LanguageName: req.GetLanguageName(),
		NativeName: req.GetNativeName(), IsDefault: req.GetIsDefault(),
		IsEnabled: req.GetIsEnabled(), SortOrder: req.GetSortOrder(),
	})
	if err != nil {
		return nil, mapBizErr(err) // 冲突→409、内部→500
	}
	return &dictv1.CreateLanguageResponse{Language: convert.LanguageToPB(m)}, nil
}

func (s *languageService) BatchCreateLanguages(ctx context.Context, req *dictv1.BatchCreateLanguagesRequest) (*dictv1.BatchCreateLanguagesResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	ins := make([]langbiz.Language, 0, len(req.GetItems()))
	for _, it := range req.GetItems() {
		ins = append(ins, langbiz.Language{
			ID: it.GetId(), LanguageName: it.GetLanguageName(),
			NativeName: it.GetNativeName(), IsDefault: it.GetIsDefault(),
			IsEnabled: it.GetIsEnabled(), SortOrder: it.GetSortOrder(),
		})
	}
	ids, err := s.biz.BatchCreate(ctx, ins)
	if err != nil {
		return nil, mapBizErr(err) // ErrUnimplemented → 501
	}
	return &dictv1.BatchCreateLanguagesResponse{CreatedIds: ids}, nil
}

func (s *languageService) UpdateLanguage(ctx context.Context, req *dictv1.UpdateLanguageRequest) (*dictv1.UpdateLanguageResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	in := langbiz.UpdateInput{}
	if req.GetLanguageName() != "" {
		v := req.GetLanguageName()
		in.LanguageName = &v
	}
	if req.GetNativeName() != "" {
		v := req.GetNativeName()
		in.NativeName = &v
	}
	if req.GetIsDefaultSet() {
		v := req.GetIsDefault()
		in.IsDefault = &v
	}
	if req.GetIsEnabledSet() {
		v := req.GetIsEnabled()
		in.IsEnabled = &v
	}
	if req.GetSortOrder() != 0 {
		v := req.GetSortOrder()
		in.SortOrder = &v
	}
	m, err := s.biz.Update(ctx, req.GetId(), in)
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.UpdateLanguageResponse{Language: convert.LanguageToPB(m)}, nil
}

func (s *languageService) DeleteLanguage(ctx context.Context, req *dictv1.DeleteLanguageRequest) (*dictv1.DeleteLanguageResponse, error) {
	deleted, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &dictv1.DeleteLanguageResponse{Deleted: deleted}, nil
}
