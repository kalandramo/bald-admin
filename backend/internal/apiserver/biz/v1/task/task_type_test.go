package task

// task_type_test.go 钉住「type 变成 enum 之后」这一侧的语义。
//
// 契约层（protojson）有个反直觉的行为：**未知枚举名不会报错**，而是静默落
// UNSPECIFIED（实测 `{"type":"CRON"}` → err=nil、type=TASK_TYPE_UNSPECIFIED）。
// 于是 biz 收到的就是空串——分不清「没给」与「给了非法值」。这两条判据锁住：
//   1. 三种合法类型各自通过/拒绝（PERIODIC 要 cron、另两种不要）；
//   2. 空串与脏值的错误**文案必须告诉调用方可选什么**，而不是打印一个空名字。
//
// 第 2 条是真实的用户可见改进：改动之前是 `unknown task type ""`——用户提供了
// 值，响应却说「空」，既没定位也没给出下一步。

import (
	"context"
	"strings"
	"testing"

	baldgorm "github.com/kalandramo/bald/contrib/store-gorm"
	"github.com/kalandramo/bald/store"

	authmodel "github.com/kalandramo/bald-admin/internal/apiserver/model"
)

const testTenant = "t-default"

func newTestBiz(t *testing.T) *Biz {
	t.Helper()
	dsn := "file:" + strings.ReplaceAll(t.Name(), "/", "_") + "?mode=memory&cache=shared&_fk=1"
	db, err := baldgorm.Open(baldgorm.WithDSN(dsn))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&authmodel.Task{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("db handle: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	st := store.NewStore[authmodel.Task](baldgorm.NewGormProvider(db,
		func(m *authmodel.Task) string { return m.ID }))
	return New(st)
}

// TestCreateTask_ValidTypes 三种类型各自的必填项：PERIODIC 要 cron，另两种不要。
func TestCreateTask_ValidTypes(t *testing.T) {
	b := newTestBiz(t)
	ctx := context.Background()

	cases := []struct {
		name     string
		in       Task
		wantCron bool
	}{
		{"periodic 带 cron", Task{TypeName: "p1", Type: TypePeriodic, CronSpec: "0 3 * * *"}, true},
		{"delay 不需要 cron", Task{TypeName: "d1", Type: TypeDelay}, false},
		{"wait_result 不需要 cron", Task{TypeName: "w1", Type: TypeWaitResult}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := b.CreateTask(ctx, testTenant, tc.in)
			if err != nil {
				t.Fatalf("CreateTask: %v", err)
			}
			if got.Type != tc.in.Type {
				t.Errorf("回读 type = %q，want %q（wire 侧是裸名，不能变）", got.Type, tc.in.Type)
			}
			if tc.wantCron && got.CronSpec == "" {
				t.Errorf("PERIODIC 应保留 cron_spec")
			}
		})
	}
}

// TestCreateTask_PeriodicRequiresCron PERIODIC 缺 cron 是 400 类错误（ErrValidation）。
func TestCreateTask_PeriodicRequiresCron(t *testing.T) {
	b := newTestBiz(t)
	_, err := b.CreateTask(context.Background(), testTenant, Task{TypeName: "p2", Type: TypePeriodic})
	if err == nil {
		t.Fatal("PERIODIC 缺 cron_spec 必须失败")
	}
	if !strings.Contains(err.Error(), "cron_spec required") {
		t.Errorf("文案应指出缺 cron_spec，got %q", err.Error())
	}
}

// TestCreateTask_UnsupportedTypeNamesTheOptions 空串/脏值 → 错误里必须列出三种可选类型。
//
// 这条对应的真实场景：前端/脚本把 "CRON" 或 "periodic"（小写）发给服务，protojson
// 静默落 UNSPECIFIED，biz 收到空串。若文案只说「未知类型 ""」，用户没法知道该怎么办。
func TestCreateTask_UnsupportedTypeNamesTheOptions(t *testing.T) {
	b := newTestBiz(t)
	for _, typ := range []string{"", "CRON"} {
		_, err := b.CreateTask(context.Background(), testTenant, Task{TypeName: "x_" + typ, Type: typ})
		if err == nil {
			t.Fatalf("type=%q 应被拒绝", typ)
		}
		msg := err.Error()
		for _, want := range []string{TypePeriodic, TypeDelay, TypeWaitResult} {
			if !strings.Contains(msg, want) {
				t.Errorf("type=%q 的错误文案应列出可选值 %q，got %q", typ, want, msg)
			}
		}
		// 不应把人误导到「你给了个空值」——那正是改动前的形态。
		if strings.Contains(msg, `unknown task type ""`) {
			t.Errorf("文案退回了旧形态（打印空名字，无下一步）：%q", msg)
		}
	}
}