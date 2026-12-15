package convert

// task_test.go 钉住 `Task.type` 从自由字符串改成 proto enum 之后的**线上形状不变**。
//
// 背景：TaskType 的值名刻意用裸名（PERIODIC / DELAY / WAIT_RESULT），而不是 buf
// STANDARD 要求的 TASK_TYPE_ 前缀（buf.yaml 已登记 except）。理由是 protojson 按
// **值名**序列化：裸名才让 `type` 字段与改动前逐字一致，存量数据（DB 里存的也是
// 裸名）、前端与既有消费者零改动。这两条判据就是那笔「零改动」的证据。

import (
	"testing"

	taskv1 "github.com/kalandramo/bald-admin/api/gen/go/task/v1"
	taskbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/task"
)

// TestTaskTypeToPB_BareNames 存储裸名 → 枚举，未知落 UNSPECIFIED（不猜）。
func TestTaskTypeToPB_BareNames(t *testing.T) {
	cases := []struct {
		in   string
		want taskv1.TaskType
	}{
		{"PERIODIC", taskv1.TaskType_PERIODIC},
		{"DELAY", taskv1.TaskType_DELAY},
		{"WAIT_RESULT", taskv1.TaskType_WAIT_RESULT},
		{"", taskv1.TaskType_TASK_TYPE_UNSPECIFIED},
		// 脏数据：字符串时代留下的任意值，落 UNSPECIFIED 而不是编一个类型
		{"CRON", taskv1.TaskType_TASK_TYPE_UNSPECIFIED},
	}
	for _, tc := range cases {
		if got := TaskTypeToPB(tc.in); got != tc.want {
			t.Errorf("TaskTypeToPB(%q) = %v，want %v", tc.in, got, tc.want)
		}
	}
}

// TestTaskTypeFromPB_UnspecifiedIsEmpty 反向：UNSPECIFIED 必须归成**空串**。
//
// 反例是「直接用 .String()」：UNSPECIFIED 的 String() 是 "TASK_TYPE_UNSPECIFIED"
// （不是空串）。那样落库会把「没有类型」写成一个有名字的值，biz 的
// `unknown task type` 校验文案也会跟着变——语义从「未提供」滑成「提供了个空类型」。
func TestTaskTypeFromPB_UnspecifiedIsEmpty(t *testing.T) {
	if got := TaskTypeFromPB(taskv1.TaskType_TASK_TYPE_UNSPECIFIED); got != "" {
		t.Errorf("UNSPECIFIED 应归空串，got %q", got)
	}
	for _, tc := range []struct {
		in   taskv1.TaskType
		want string
	}{
		{taskv1.TaskType_PERIODIC, "PERIODIC"},
		{taskv1.TaskType_DELAY, "DELAY"},
		{taskv1.TaskType_WAIT_RESULT, "WAIT_RESULT"},
	} {
		if got := TaskTypeFromPB(tc.in); got != tc.want {
			t.Errorf("TaskTypeFromPB(%v) = %q，want %q", tc.in, got, tc.want)
		}
	}
}

// TestTaskToPB_TypeSurvivesRoundTrip 端到端那一段：biz DTO → proto →（前端拿到的
// JSON 值名）→ 回到裸名，全程逐字不变。判据里直接比**枚举值名**，因为那才是 wire
// 上的字节（protojson 输出 `"PERIODIC"`）。
func TestTaskToPB_TypeSurvivesRoundTrip(t *testing.T) {
	for _, bare := range []string{"PERIODIC", "DELAY", "WAIT_RESULT"} {
		pb := TaskToPB(&taskbiz.Task{TypeName: "t_" + bare, Type: bare})
		if pb.GetType().String() != bare {
			t.Errorf("wire 值名 = %q，want %q（改名会破坏存量消费者）", pb.GetType().String(), bare)
		}
		if got := TaskTypeFromPB(pb.GetType()); got != bare {
			t.Errorf("往返后 = %q，want %q", got, bare)
		}
	}
}