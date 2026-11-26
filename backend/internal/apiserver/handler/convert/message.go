package convert

// message.go 站内消息域的 biz DTO → proto 投影。
// Create/Get/Send response 逐字保留迁移前 `c.JSON(...)` 顶层直出 DTO 的形状。
// 时间戳（created_at/read_at）是 Unix 秒，改 Timestamp（D5）；omitempty 字段
// 仅非零时设置。enabled/broadcast 用 optional bool 保 presence。

import (
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	messagev1 "github.com/kalandramo/bald-admin/api/gen/go/message/v1"
	msgbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/message"
)

// unixToTS Unix 秒 → Timestamp（零值返 nil，保 omitempty 语义）。
func unixToTS(ns int64) *timestamppb.Timestamp {
	if ns == 0 {
		return nil
	}
	return timestamppb.New(time.Unix(ns, 0))
}

// MessageToPB msgbiz.Message → proto Message。
func MessageToPB(m *msgbiz.Message) *messagev1.Message {
	if m == nil {
		return nil
	}
	return &messagev1.Message{
		Id: m.ID, Title: m.Title, Content: m.Content, Status: m.Status,
		Type: m.Type, SenderId: m.SenderID, SenderName: m.SenderName,
		CategoryId: m.CategoryID, CreatedAt: unixToTS(m.CreatedAt),
	}
}

// CategoryToPB msgbiz.Category → proto Category。
func CategoryToPB(m *msgbiz.Category) *messagev1.Category {
	if m == nil {
		return nil
	}
	return &messagev1.Category{
		Id: m.ID, Name: m.Name, Code: m.Code, SortOrder: m.SortOrder,
		Enabled: proto.Bool(m.Enabled), Remark: m.Remark,
	}
}

// RecipientToPB msgbiz.Recipient → proto Recipient。
func RecipientToPB(m *msgbiz.Recipient) *messagev1.Recipient {
	if m == nil {
		return nil
	}
	return &messagev1.Recipient{
		Id: m.ID, MessageId: m.MessageID, RecipientUserId: m.RecipientUserID,
		SenderUserId: m.SenderUserID, Title: m.Title, Content: m.Content,
		Status: m.Status, ReadAt: unixToTS(m.ReadAt), CreatedAt: unixToTS(m.CreatedAt),
	}
}

// CreateMessageResponse 构造创建响应（平铺 Message 字段）。
func CreateMessageResponse(m *msgbiz.Message) *messagev1.CreateMessageResponse {
	if m == nil {
		return &messagev1.CreateMessageResponse{}
	}
	return &messagev1.CreateMessageResponse{
		Id: m.ID, Title: m.Title, Content: m.Content, Status: m.Status,
		Type: m.Type, SenderId: m.SenderID, SenderName: m.SenderName,
		CategoryId: m.CategoryID, CreatedAt: unixToTS(m.CreatedAt),
	}
}

// GetMessageResponse 构造查询响应（平铺 Message 字段）。
func GetMessageResponse(m *msgbiz.Message) *messagev1.GetMessageResponse {
	if m == nil {
		return &messagev1.GetMessageResponse{}
	}
	return &messagev1.GetMessageResponse{
		Id: m.ID, Title: m.Title, Content: m.Content, Status: m.Status,
		Type: m.Type, SenderId: m.SenderID, SenderName: m.SenderName,
		CategoryId: m.CategoryID, CreatedAt: unixToTS(m.CreatedAt),
	}
}

// SendMessageResponse 构造发送响应（平铺 SendResult 字段）。
func SendMessageResponse(m *msgbiz.SendResult) *messagev1.SendMessageResponse {
	if m == nil {
		return &messagev1.SendMessageResponse{}
	}
	return &messagev1.SendMessageResponse{
		MessageId: m.MessageID, Delivered: int32(m.Delivered),
		Failed: int32(m.Failed), Broadcast: proto.Bool(m.Broadcast),
	}
}

// CreateCategoryResponse 构造创建响应（平铺 Category 字段）。
func CreateCategoryResponse(m *msgbiz.Category) *messagev1.CreateCategoryResponse {
	if m == nil {
		return &messagev1.CreateCategoryResponse{}
	}
	return &messagev1.CreateCategoryResponse{
		Id: m.ID, Name: m.Name, Code: m.Code, SortOrder: m.SortOrder,
		Enabled: proto.Bool(m.Enabled), Remark: m.Remark,
	}
}

// GetCategoryResponse 构造查询响应（平铺 Category 字段）。
func GetCategoryResponse(m *msgbiz.Category) *messagev1.GetCategoryResponse {
	if m == nil {
		return &messagev1.GetCategoryResponse{}
	}
	return &messagev1.GetCategoryResponse{
		Id: m.ID, Name: m.Name, Code: m.Code, SortOrder: m.SortOrder,
		Enabled: proto.Bool(m.Enabled), Remark: m.Remark,
	}
}

// GetRecipientResponse 构造查询响应（平铺 Recipient 字段）。
func GetRecipientResponse(m *msgbiz.Recipient) *messagev1.GetRecipientResponse {
	if m == nil {
		return &messagev1.GetRecipientResponse{}
	}
	return &messagev1.GetRecipientResponse{
		Id: m.ID, MessageId: m.MessageID, RecipientUserId: m.RecipientUserID,
		SenderUserId: m.SenderUserID, Title: m.Title, Content: m.Content,
		Status: m.Status, ReadAt: unixToTS(m.ReadAt), CreatedAt: unixToTS(m.CreatedAt),
	}
}
