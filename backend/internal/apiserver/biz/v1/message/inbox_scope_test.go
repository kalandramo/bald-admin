package message

// inbox_scope_test.go 钉住收件箱的**用户作用域**与**状态白名单**。
//
// 两个反例都是 2026-12-15 联调实测到的真缺陷（先用 curl 复现，再修）：
//
//  1. 越权：alice 拿 bob 的收件记录 id（格式 `<tenant>:msg:<uuid>:<userID>`，可推导）
//     调 `GET /v1/inbox/{id}` 读到 bob 的消息正文，再调 `POST /v1/inbox/{id}/read`
//     把 bob 的记录改成了 READ。当时 biz 只按 id 查，没有任何用户过滤。
//  2. 脏状态：`POST /v1/inbox/mark-status {"status":"GARBAGE"}` 返回 200 并原样落库，
//     条目随后既不是 READ 也不是 UNREAD——任何按状态分类的界面都归不了类。
//
// 修法：四个入口都带 userID 过滤（越权按 NotFound，与 secret 域同姿态），
// MarkStatus 只接受 UNREAD / READ。

import (
	"context"
	"testing"
	"time"

	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/store"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

const (
	testTenant = "t-default"
	aliceID    = "u-alice"
	bobID      = "u-bob"
)

func newInboxBiz(t *testing.T) *Biz {
	t.Helper()
	db, err := baldgorm.Open(baldgorm.WithDSN("file::memory:?cache=shared"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	t.Cleanup(func() {
		if sqlDB, derr := db.DB(); derr == nil {
			_ = sqlDB.Close()
		}
	})
	if err := db.AutoMigrate(&authmodel.InternalMessage{}, &authmodel.InternalMessageRecipient{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	b := New(
		store.NewStore[authmodel.InternalMessage](baldgorm.NewGormProvider(db,
			func(m *authmodel.InternalMessage) string { return m.ID })),
		nil,
		store.NewStore[authmodel.InternalMessageRecipient](baldgorm.NewGormProvider(db,
			func(r *authmodel.InternalMessageRecipient) string { return r.ID })),
		nil,
	)
	return b
}

// seedInbox 造一条消息 + 两个收件人记录（alice / bob），返回 <msgID>:<userID> 形式的 id。
func seedInbox(t *testing.T, b *Biz) (aliceRID, bobRID string) {
	t.Helper()
	now := time.Now()
	msgID := testTenant + ":msg:test-1"
	for _, r := range []*authmodel.InternalMessageRecipient{
		{
			ID: msgID + ":" + aliceID, TenantID: testTenant, MessageID: msgID,
			RecipientUserID: aliceID, Title: "给 alice", Content: "alice 的内容",
			Status: RecipientUnread, CreatedAt: now,
		},
		{
			ID: msgID + ":" + bobID, TenantID: testTenant, MessageID: msgID,
			RecipientUserID: bobID, Title: "给 bob", Content: "bob 的内容",
			Status: RecipientUnread, CreatedAt: now,
		},
	} {
		if err := b.recipientStore.Create(context.Background(), r); err != nil {
			t.Fatalf("seed recipient: %v", err)
		}
	}
	return msgID + ":" + aliceID, msgID + ":" + bobID
}

func TestInbox_CrossUserAccessIsNotFound(t *testing.T) {
	b := newInboxBiz(t)
	aliceRID, bobRID := seedInbox(t, b)
	ctx := context.Background()

	// alice 读自己的 → 正常
	if _, err := b.GetRecipient(ctx, aliceID, aliceRID); err != nil {
		t.Fatalf("alice 读自己的收件记录应成功: %v", err)
	}

	// alice 读 bob 的 → NotFound（不是把正文交出去）
	if _, err := b.GetRecipient(ctx, aliceID, bobRID); err == nil {
		t.Fatal("alice 读到了 bob 的收件记录——用户作用域失效")
	}

	// alice 把 bob 的标记已读 → 失败，且 bob 的状态不变
	if err := b.MarkAsRead(ctx, aliceID, bobRID); err == nil {
		t.Fatal("alice 改动了 bob 的收件状态——用户作用域失效")
	}
	got, err := b.GetRecipient(ctx, bobID, bobRID)
	if err != nil {
		t.Fatalf("bob 读自己的应成功: %v", err)
	}
	if got.Status != RecipientUnread {
		t.Fatalf("bob 的记录被越权改动：status=%s", got.Status)
	}

	// alice 从收件箱删 bob 的 → 失败，且 bob 仍能看到
	if err := b.DeleteFromInbox(ctx, aliceID, bobRID); err == nil {
		t.Fatal("alice 删掉了 bob 的收件记录——用户作用域失效")
	}
	inbox, err := b.ListUserInbox(ctx, bobID)
	if err != nil {
		t.Fatalf("bob ListUserInbox: %v", err)
	}
	if len(inbox) != 1 {
		t.Fatalf("bob 的收件箱条目数 = %d, want 1（被越权删除？）", len(inbox))
	}
}

func TestInbox_MarkStatusWhitelist(t *testing.T) {
	b := newInboxBiz(t)
	aliceRID, _ := seedInbox(t, b)
	ctx := context.Background()

	// 合法：标记已读、再标记未读
	for _, status := range []string{RecipientRead, RecipientUnread} {
		if err := b.MarkStatus(ctx, aliceID, []string{aliceRID}, status); err != nil {
			t.Fatalf("MarkStatus(%s) 应成功: %v", status, err)
		}
		got, err := b.GetRecipient(ctx, aliceID, aliceRID)
		if err != nil {
			t.Fatalf("读回失败: %v", err)
		}
		if got.Status != status {
			t.Fatalf("标记 %s 后读回 %s", status, got.Status)
		}
	}

	// 非法：脏值必须被拒，且不落库
	for _, status := range []string{"GARBAGE", RecipientDeleted, RecipientRevoked, ""} {
		if err := b.MarkStatus(ctx, aliceID, []string{aliceRID}, status); err == nil {
			t.Fatalf("MarkStatus(%q) 应被拒（用户只能设 READ/UNREAD）", status)
		}
	}
	got, _ := b.GetRecipient(ctx, aliceID, aliceRID)
	if got.Status != RecipientUnread {
		t.Fatalf("非法状态被写入：status=%s", got.Status)
	}
}

func TestInbox_MarkStatusIgnoresOtherUsersSilently(t *testing.T) {
	b := newInboxBiz(t)
	aliceRID, bobRID := seedInbox(t, b)
	ctx := context.Background()

	// 批量接口混入别人的 id：只改自己的，别人的那条跳过（既有语义：不存在即 continue）
	if err := b.MarkStatus(ctx, aliceID, []string{aliceRID, bobRID}, RecipientRead); err != nil {
		t.Fatalf("MarkStatus 批量应成功: %v", err)
	}
	mine, _ := b.GetRecipient(ctx, aliceID, aliceRID)
	if mine.Status != RecipientRead {
		t.Fatalf("自己的那条应为 READ，got %s", mine.Status)
	}
	other, _ := b.GetRecipient(ctx, bobID, bobRID)
	if other.Status != RecipientUnread {
		t.Fatalf("别人的那条不该被改：status=%s", other.Status)
	}
}