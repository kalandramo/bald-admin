package org

// position_set_test.go 钉住契约里 `*_set` 那几个位的兑现。
//
// 背景（2026-12-15 联调实测的真缺陷）：`UpdatePositionRequest` 声明了
// headcount_set / sort_order_set / level_set / is_key_position_set，gin 层也确实
// 读了它们并赋值给 biz DTO——但 biz.UpdatePosition 当时用的是
// `if p.Headcount > 0`、`if p.SortOrder > 0`、`if p.Level != 0` 判断，而且**根本
// 不读 IsKeyPosition**。后果是三个值改不成 0，第四个（是否关键岗位）完全改不了，
// 且**一条错误都不报**——契约承诺 vs 实现能力的静默落差。
//
// 判据用 sqlite 内存库直测 biz，不依赖 HTTP 层：这一层才是丢失 set 位的地方。

import (
	"context"
	"strings"
	"testing"

	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/store"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

func newPositionBiz(t *testing.T) *Biz {
	t.Helper()
	dsn := "file:" + strings.ReplaceAll(t.Name(), "/", "_") + "?mode=memory&cache=shared&_fk=1"
	db, err := baldgorm.Open(baldgorm.WithDSN(dsn))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&authmodel.Position{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("db handle: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	ps := store.NewStore[authmodel.Position](baldgorm.NewGormProvider(db,
		func(m *authmodel.Position) string { return m.ID }))
	return New(nil, ps, nil)
}

// TestUpdatePosition_SetBitsCanZero 三个数值字段：带 set 位时**能写 0**。
func TestUpdatePosition_SetBitsCanZero(t *testing.T) {
	b := newPositionBiz(t)
	ctx := context.Background()

	if _, err := b.CreatePosition(ctx, testTenant, Position{
		Code: "lead", Name: "负责人", Headcount: 5, SortOrder: 3, Level: 2,
		IsKeyPosition: true,
	}); err != nil {
		t.Fatalf("create: %v", err)
	}

	// 全部清零（带 set 位）
	if err := b.UpdatePosition(ctx, testTenant, "lead", Position{
		Headcount: 0, HeadcountSet: true,
		SortOrder: 0, SortOrderSet: true,
		Level: 0, LevelSet: true,
	}); err != nil {
		t.Fatalf("update: %v", err)
	}

	got, err := b.GetPosition(ctx, testTenant, "lead")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if got.Headcount != 0 {
		t.Errorf("headcount = %d，want 0（set 位必须让 0 生效）", got.Headcount)
	}
	if got.SortOrder != 0 {
		t.Errorf("sort_order = %d，want 0", got.SortOrder)
	}
	if got.Level != 0 {
		t.Errorf("level = %d，want 0", got.Level)
	}
}

// TestUpdatePosition_SetBitTogglesKeyPosition 是否关键岗位：从 true 改成 false 必须生效。
//
// 这条是旧实现**完全做不到**的（更新路径不读该字段）。
func TestUpdatePosition_SetBitTogglesKeyPosition(t *testing.T) {
	b := newPositionBiz(t)
	ctx := context.Background()

	if _, err := b.CreatePosition(ctx, testTenant, Position{
		Code: "arch", Name: "架构师", IsKeyPosition: true,
	}); err != nil {
		t.Fatalf("create: %v", err)
	}

	if err := b.UpdatePosition(ctx, testTenant, "arch", Position{
		IsKeyPosition: false, IsKeyPositionSet: true,
	}); err != nil {
		t.Fatalf("update: %v", err)
	}

	got, err := b.GetPosition(ctx, testTenant, "arch")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if got.IsKeyPosition {
		t.Error("is_key_position 仍是 true：set 位没有兑现（旧实现在这里静默失效）")
	}
}

// TestUpdatePosition_WithoutSetBitKeepsNonZeroSemantics 不带 set 位时保留旧语义：
// 非零值照写，0 不写。这是给「只填值不填标志」的旧调用方留的兼容面。
func TestUpdatePosition_WithoutSetBitKeepsNonZeroSemantics(t *testing.T) {
	b := newPositionBiz(t)
	ctx := context.Background()

	if _, err := b.CreatePosition(ctx, testTenant, Position{Code: "p1", Name: "岗位", Headcount: 5}); err != nil {
		t.Fatalf("create: %v", err)
	}
	// 不带 set 位、值为 0 → 不改（旧语义）
	if err := b.UpdatePosition(ctx, testTenant, "p1", Position{Headcount: 0}); err != nil {
		t.Fatalf("update: %v", err)
	}
	got, _ := b.GetPosition(ctx, testTenant, "p1")
	if got.Headcount != 5 {
		t.Errorf("不带 set 位时 headcount 不应被 0 覆盖，got %d", got.Headcount)
	}
	// 不带 set 位、非零 → 照写
	if err := b.UpdatePosition(ctx, testTenant, "p1", Position{Headcount: 9}); err != nil {
		t.Fatalf("update: %v", err)
	}
	got, _ = b.GetPosition(ctx, testTenant, "p1")
	if got.Headcount != 9 {
		t.Errorf("不带 set 位的非零值应生效，got %d", got.Headcount)
	}
}