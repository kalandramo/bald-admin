package gin

// redis_cache_monitor.go Redis 缓存监控 REST service 实现（接口由 gen domain
// 从 redis_cache_monitor.proto 派生，见 redis_cache_monitor.bind.gen.go）。
// 只读运维接口，admin 专属（object 归一化 "redis_cache_monitor"）。

import (
	"context"

	"google.golang.org/protobuf/types/known/timestamppb"

	adminv1 "github.com/kalandramo/bald-admin/api/gen/go/admin/v1"
	cmbiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/cachemonitor"
)

// cachemonitorService 实现 RedisCacheMonitorService REST 接口。
type cachemonitorService struct {
	biz *cmbiz.Biz
}

// NewCacheMonitorService 构造 cachemonitor 域 REST service 实现。
func NewCacheMonitorService(biz *cmbiz.Biz) *cachemonitorService {
	return &cachemonitorService{biz: biz}
}

func (s *cachemonitorService) GetRedisCacheMonitor(ctx context.Context, _ *adminv1.GetRedisCacheMonitorRequest) (*adminv1.RedisCacheMonitorInfo, error) {
	res, err := s.biz.Info(ctx)
	if err != nil {
		return nil, mapBizErr(err)
	}
	return toMonitorPB(res), nil
}

// toMonitorPB biz 结果 → proto（fail-soft：空视图也返回 200）。
func toMonitorPB(r *cmbiz.Result) *adminv1.RedisCacheMonitorInfo {
	out := &adminv1.RedisCacheMonitorInfo{DbSize: r.DBSize}
	for _, s := range r.Sections {
		sec := &adminv1.InfoSection{Name: s.Name}
		for _, e := range s.Entries {
			sec.Entries = append(sec.Entries, &adminv1.InfoEntry{Key: e.Key, Value: e.Value})
		}
		out.Sections = append(out.Sections, sec)
	}
	for _, sl := range r.Slowlog {
		out.Slowlog = append(out.Slowlog, &adminv1.SlowLogEntry{
			Id:           sl.ID,
			CreatedAt:    timestamppb.New(sl.CreatedAt),
			DurationUsec: sl.DurationUsec,
		})
	}
	return out
}
