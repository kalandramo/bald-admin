// Package gin 提供站内消息域的 HTTP service 实现。
package gin

// message.go 站内消息 REST service 实现（接口由 gen domain 从 message.proto
// 派生，见 message.bind.gen.go）。迁移前是手写 RegisterMessage，现在保留四个
// service：ctx 取 tenant/user/name、biz 调用、mapMsgErr（reason 保形）+ PB 响应。
// SSE 发布链路（biz.SetPublisher）不在此文件，完全不动。

import (
	"context"
	"errors"

	"github.com/kalandramo/bald/berrors"
	"github.com/kalandramo/bald/authn"

	messagev1 "github.com/kalandramo/bald-admin/api/gen/go/message/v1"
	msgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/message"
	"github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// 四个 service 实现。
type messageService struct{ biz *msgbiz.Biz }
type messageCategoryService struct{ biz *msgbiz.Biz }
type inboxService struct{ biz *msgbiz.Biz }
type recipientService struct{ biz *msgbiz.Biz }

func NewMessageService(biz *msgbiz.Biz) *messageService { return &messageService{biz: biz} }
func NewMessageCategoryService(biz *msgbiz.Biz) *messageCategoryService {
	return &messageCategoryService{biz: biz}
}
func NewInboxService(biz *msgbiz.Biz) *inboxService         { return &inboxService{biz: biz} }
func NewRecipientService(biz *msgbiz.Biz) *recipientService { return &recipientService{biz: biz} }

// msgOp 取租户 ID / 用户 ID / 用户名（服务端 ctx 注入，防客户端伪造）。
func msgOp(ctx context.Context) (string, string, string) {
	claims := authn.AuthClaimsFromContext(ctx)
	if claims == nil {
		return "", "", ""
	}
	return claims.TenantID, claims.Subject, claims.Name
}

// reqMessage 把平铺 create/update 请求还原为 biz Message。
func reqMessageCreate(req *messagev1.CreateMessageRequest) msgbiz.Message {
	return msgbiz.Message{
		Title: req.GetTitle(), Content: req.GetContent(), Status: req.GetStatus(),
		Type: req.GetType(), SenderID: req.GetSenderId(), SenderName: req.GetSenderName(),
		CategoryID: req.GetCategoryId(),
	}
}

// ---- MessageService ----

func (s *messageService) CreateMessage(ctx context.Context, req *messagev1.CreateMessageRequest) (*messagev1.CreateMessageResponse, error) {
	tid, uid, name := msgOp(ctx)
	res, err := s.biz.CreateMessage(ctx, tid, uid, name, reqMessageCreate(req))
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.CreateMessageResponse(res), nil
}

func (s *messageService) ListMessages(ctx context.Context, _ *messagev1.ListMessagesRequest) (*messagev1.ListMessagesResponse, error) {
	tid, _, _ := msgOp(ctx)
	items, err := s.biz.ListMessages(ctx, tid)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	out := make([]*messagev1.Message, 0, len(items))
	for i := range items {
		out = append(out, convert.MessageToPB(&items[i]))
	}
	return &messagev1.ListMessagesResponse{Items: out}, nil
}

func (s *messageService) SendMessage(ctx context.Context, req *messagev1.SendMessageRequest) (*messagev1.SendMessageResponse, error) {
	tid, uid, name := msgOp(ctx)
	res, err := s.biz.SendMessage(ctx, tid, uid, name, msgbiz.SendRequest{
		Title: req.GetTitle(), Content: req.GetContent(), Type: req.GetType(),
		CategoryID: req.GetCategoryId(), TargetAll: req.GetTargetAll(),
		RecipientUserID: req.GetRecipientUserId(), TargetUserIDs: req.GetTargetUserIds(),
	})
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.SendMessageResponse(res), nil
}

func (s *messageService) RevokeMessage(ctx context.Context, req *messagev1.RevokeMessageRequest) (*messagev1.RevokeMessageResponse, error) {
	if err := s.biz.RevokeMessage(ctx, req.GetId(), req.GetUserId()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.RevokeMessageResponse{Message: "revoked"}, nil
}

func (s *messageService) GetMessage(ctx context.Context, req *messagev1.GetMessageRequest) (*messagev1.GetMessageResponse, error) {
	res, err := s.biz.GetMessage(ctx, req.GetId())
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.GetMessageResponse(res), nil
}

func (s *messageService) UpdateMessage(ctx context.Context, req *messagev1.UpdateMessageRequest) (*messagev1.UpdateMessageResponse, error) {
	m := msgbiz.Message{
		Title: req.GetTitle(), Content: req.GetContent(), Status: req.GetStatus(),
		Type: req.GetType(), SenderID: req.GetSenderId(), SenderName: req.GetSenderName(),
		CategoryID: req.GetCategoryId(),
	}
	if err := s.biz.UpdateMessage(ctx, req.GetId(), m); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.UpdateMessageResponse{Message: "updated"}, nil
}

func (s *messageService) DeleteMessage(ctx context.Context, req *messagev1.DeleteMessageRequest) (*messagev1.DeleteMessageResponse, error) {
	if err := s.biz.DeleteMessage(ctx, req.GetId()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.DeleteMessageResponse{Message: "deleted"}, nil
}

// ---- MessageCategoryService ----

func (s *messageCategoryService) CreateCategory(ctx context.Context, req *messagev1.CreateCategoryRequest) (*messagev1.CreateCategoryResponse, error) {
	tid, _, _ := msgOp(ctx)
	c := msgbiz.Category{
		Name: req.GetName(), Code: req.GetCode(), SortOrder: req.GetSortOrder(),
		Enabled: req.GetEnabled(), Remark: req.GetRemark(),
	}
	res, err := s.biz.CreateCategory(ctx, tid, c)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.CreateCategoryResponse(res), nil
}

func (s *messageCategoryService) ListCategories(ctx context.Context, _ *messagev1.ListCategoriesRequest) (*messagev1.ListCategoriesResponse, error) {
	tid, _, _ := msgOp(ctx)
	items, err := s.biz.ListCategories(ctx, tid)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	out := make([]*messagev1.Category, 0, len(items))
	for i := range items {
		out = append(out, convert.CategoryToPB(&items[i]))
	}
	return &messagev1.ListCategoriesResponse{Items: out}, nil
}

func (s *messageCategoryService) CountCategories(ctx context.Context, _ *messagev1.CountCategoriesRequest) (*messagev1.CountCategoriesResponse, error) {
	tid, _, _ := msgOp(ctx)
	n, err := s.biz.CountCategories(ctx, tid)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.CountCategoriesResponse{Total: uint32(n)}, nil
}

func (s *messageCategoryService) GetCategory(ctx context.Context, req *messagev1.GetCategoryRequest) (*messagev1.GetCategoryResponse, error) {
	res, err := s.biz.GetCategory(ctx, req.GetId())
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.GetCategoryResponse(res), nil
}

func (s *messageCategoryService) UpdateCategory(ctx context.Context, req *messagev1.UpdateCategoryRequest) (*messagev1.UpdateCategoryResponse, error) {
	c := msgbiz.Category{
		Name: req.GetName(), Code: req.GetCode(), SortOrder: req.GetSortOrder(),
		Enabled: req.GetEnabled(), Remark: req.GetRemark(),
	}
	if err := s.biz.UpdateCategory(ctx, req.GetId(), c); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.UpdateCategoryResponse{Message: "updated"}, nil
}

func (s *messageCategoryService) DeleteCategory(ctx context.Context, req *messagev1.DeleteCategoryRequest) (*messagev1.DeleteCategoryResponse, error) {
	if err := s.biz.DeleteCategory(ctx, req.GetId()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.DeleteCategoryResponse{Message: "deleted"}, nil
}

// ---- InboxService ----

func (s *inboxService) ListUserInbox(ctx context.Context, _ *messagev1.ListUserInboxRequest) (*messagev1.ListUserInboxResponse, error) {
	_, uid, _ := msgOp(ctx)
	items, err := s.biz.ListUserInbox(ctx, uid)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	out := make([]*messagev1.Recipient, 0, len(items))
	for i := range items {
		out = append(out, convert.RecipientToPB(&items[i]))
	}
	return &messagev1.ListUserInboxResponse{Items: out}, nil
}

func (s *inboxService) GetRecipient(ctx context.Context, req *messagev1.GetRecipientRequest) (*messagev1.GetRecipientResponse, error) {
	_, uid, _ := msgOp(ctx)
	res, err := s.biz.GetRecipient(ctx, uid, req.GetId())
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return convert.GetRecipientResponse(res), nil
}

func (s *inboxService) MarkAsRead(ctx context.Context, req *messagev1.MarkAsReadRequest) (*messagev1.MarkAsReadResponse, error) {
	_, uid, _ := msgOp(ctx)
	if err := s.biz.MarkAsRead(ctx, uid, req.GetId()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.MarkAsReadResponse{Message: "marked as read"}, nil
}

func (s *inboxService) MarkStatus(ctx context.Context, req *messagev1.MarkStatusRequest) (*messagev1.MarkStatusResponse, error) {
	_, uid, _ := msgOp(ctx)
	if err := s.biz.MarkStatus(ctx, uid, req.GetIds(), req.GetStatus()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.MarkStatusResponse{Message: "ok"}, nil
}

func (s *inboxService) DeleteFromInbox(ctx context.Context, req *messagev1.DeleteFromInboxRequest) (*messagev1.DeleteFromInboxResponse, error) {
	_, uid, _ := msgOp(ctx)
	if err := s.biz.DeleteFromInbox(ctx, uid, req.GetId()); err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.DeleteFromInboxResponse{Message: "deleted"}, nil
}

// ---- RecipientService ----

func (s *recipientService) CountRecipients(ctx context.Context, _ *messagev1.CountRecipientsRequest) (*messagev1.CountRecipientsResponse, error) {
	tid, _, _ := msgOp(ctx)
	n, err := s.biz.CountRecipients(ctx, tid)
	if err != nil {
		return nil, mapMsgErr(err)
	}
	return &messagev1.CountRecipientsResponse{Total: uint32(n)}, nil
}

func (s *recipientService) GetRecipientsByIDs(ctx context.Context, req *messagev1.GetRecipientsByIDsRequest) (*messagev1.GetRecipientsByIDsResponse, error) {
	items, err := s.biz.GetRecipientsByIDs(ctx, req.GetIds())
	if err != nil {
		return nil, mapMsgErr(err)
	}
	out := make([]*messagev1.Recipient, 0, len(items))
	for i := range items {
		out = append(out, convert.RecipientToPB(&items[i]))
	}
	return &messagev1.GetRecipientsByIDsResponse{Items: out}, nil
}

// mapMsgErr 映射站内消息域 biz 错误为固定 reason（D6：与迁移前 writeMsgErr 逐字一致）。
func mapMsgErr(err error) error {
	switch {
	case errors.Is(err, msgbiz.ErrNotFound):
		return berrors.NotFound("message/not_found").WithMessage("%s", err)
	case errors.Is(err, msgbiz.ErrConflict):
		return berrors.AlreadyExists("message/conflict").WithMessage("%s", err)
	case errors.Is(err, msgbiz.ErrValidation):
		return berrors.BadRequest("message/invalid_request").WithMessage("%s", err)
	default:
		return mapBizErr(err)
	}
}
