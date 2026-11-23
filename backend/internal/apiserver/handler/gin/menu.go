package gin

// menu.go 菜单管理 REST service 实现（接口由 gen domain 从 menu.proto 派生，
// 见 menu.bind.gen.go）。REST 路径用单数段（/v1/menu），与 gRPC
// DefaultGRPCObject("MenuService/...")="menu" 同源——casbin 策略单写即覆盖双协议。

import (
	"context"

	menuv1 "github.com/kalandramo/bald-admin/api/gen/go/menu/v1"
	menubiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/menu"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// menuService 实现 MenuService REST 接口。
type menuService struct {
	biz *menubiz.Biz
}

// NewMenuService 构造 menu 域 REST service 实现。
func NewMenuService(biz *menubiz.Biz) *menuService {
	return &menuService{biz: biz}
}

func (s *menuService) ListMenus(ctx context.Context, _ *menuv1.ListMenusRequest) (*menuv1.ListMenusResponse, error) {
	roots, total, err := s.biz.ListTree(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*menuv1.Menu, 0, len(roots))
	for _, m := range roots {
		items = append(items, convert.MenuToPBTree(m))
	}
	return &menuv1.ListMenusResponse{Items: items, Total: uint32(total)}, nil
}

func (s *menuService) GetMenu(ctx context.Context, req *menuv1.GetMenuRequest) (*menuv1.GetMenuResponse, error) {
	m, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &menuv1.GetMenuResponse{Menu: convert.MenuToPB(m)}, nil
}

func (s *menuService) CreateMenu(ctx context.Context, req *menuv1.CreateMenuRequest) (*menuv1.CreateMenuResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	m, err := s.biz.Create(ctx, req.GetId(), req.GetParentId(),
		menuTypeString(req.GetType()), req.GetName(), req.GetPath(),
		req.GetComponent(), req.GetTitle(), req.GetIcon(), req.GetOrder(), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	return &menuv1.CreateMenuResponse{Menu: convert.MenuToPB(m)}, nil
}

func (s *menuService) UpdateMenu(ctx context.Context, req *menuv1.UpdateMenuRequest) (*menuv1.UpdateMenuResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	// UNSPECIFIED 表示「不改」，映射空串交给 biz 跳过；order 用显式 order_set 位。
	m, err := s.biz.Update(ctx, req.GetId(),
		req.GetParentId(), menuTypeString(req.GetType()), req.GetName(), req.GetPath(),
		req.GetComponent(), req.GetTitle(), req.GetIcon(), req.GetOrder(), req.GetOrderSet(),
		menuStatusString(req.GetStatus()), req.GetRemark())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	return &menuv1.UpdateMenuResponse{Menu: convert.MenuToPB(m)}, nil
}

func (s *menuService) DeleteMenu(ctx context.Context, req *menuv1.DeleteMenuRequest) (*menuv1.DeleteMenuResponse, error) {
	deleted, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // 校验→400（biz 产 berrors）、NotFound→404、内部→500
	}
	if deleted == 0 {
		return nil, notFound("menu/not_found", "menu not found")
	}
	return &menuv1.DeleteMenuResponse{Deleted: req.GetId()}, nil
}

// menuTypeString / menuStatusString proto 枚举 → 存储字符串（UNSPECIFIED=不改→空串）。
func menuTypeString(t menuv1.Menu_Type) string {
	if t == menuv1.Menu_TYPE_UNSPECIFIED {
		return ""
	}
	return t.String()[len("TYPE_"):] // "TYPE_MENU" → "MENU"
}

func menuStatusString(s menuv1.Menu_Status) string {
	if s == menuv1.Menu_STATUS_UNSPECIFIED {
		return ""
	}
	return s.String()[len("STATUS_"):] // "STATUS_ON" → "ON"
}
