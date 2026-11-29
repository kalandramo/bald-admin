package gin

// file.go 文件管理 REST service 实现（接口由 gen domain 从 file.proto 派生，
// 见 file.bind.gen.go）+ **两条手写逃生口路由**（multipart 上传 / 原始字节流
// 下载）。
//
// 为何 file 域保留手写路由：google.api.http 注解承载不了两种形态——
//   - POST /v1/file/upload：multipart/form-data（FormFile + 请求体硬上限
//     MaxBytesReader + 尺寸预检），protojson 绑定装不下文件流；
//   - GET /v1/file/:id/download：原始字节流响应（Content-Disposition + 二进制
//     mime），protojson 编码不适用。
// 两条路由的注解已从 proto 摘除（退出绑定生成与路由清单），gRPC 方法原样
// 保留——impl 的 UploadFile/DownloadFile 方法即 gRPC 语义（bytes 字段）。
//
// 其余三条（get/list/delete）走注解派生绑定，与全仓一致。

import (
	"context"
	"io"
	"net/http"
	"net/url"

	gingonic "github.com/gin-gonic/gin"

	"github.com/kalandramo/bald/berrors"
	web "github.com/kalandramo/bald/transport/web"

	filev1 "github.com/kalandramo/bald-admin/api/gen/go/file/v1"
	filebiz "github.com/kalandramo/bald-admin/internal/apiserver/biz/v1/file"
	convert "github.com/kalandramo/bald-admin/internal/apiserver/handler/convert"
)

// fileService 实现 FileService REST 接口（5 方法全集；upload/download 不经
// 生成路由——见文件头注）。
type fileService struct {
	biz *filebiz.Biz
}

// NewFileService 构造 file 域 REST service 实现。
func NewFileService(biz *filebiz.Biz) *fileService {
	return &fileService{biz: biz}
}

func (s *fileService) GetFile(ctx context.Context, req *filev1.GetFileRequest) (*filev1.GetFileResponse, error) {
	m, err := s.biz.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &filev1.GetFileResponse{File: convert.FileToPB(m)}, nil
}

func (s *fileService) ListFiles(ctx context.Context, req *filev1.ListFilesRequest) (*filev1.ListFilesResponse, error) {
	fs, total, err := s.biz.List(ctx, req.GetFileName(), req.GetMimeType())
	if err != nil {
		return nil, mapBizErr(err)
	}
	items := make([]*filev1.File, 0, len(fs))
	for _, f := range fs {
		items = append(items, convert.FileToPB(f))
	}
	return &filev1.ListFilesResponse{Items: items, Total: uint32(total)}, nil
}

func (s *fileService) DeleteFile(ctx context.Context, req *filev1.DeleteFileRequest) (*filev1.DeleteFileResponse, error) {
	deleted, err := s.biz.Delete(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err) // NotFound→404、内部→500
	}
	return &filev1.DeleteFileResponse{Deleted: deleted}, nil
}

// UploadFile proto bytes 语义的上传（gRPC 面走这条；REST 面的 multipart
// 入口是 MountSpecialRoutes 的手写路由——文件流不进 protojson 绑定）。
func (s *fileService) UploadFile(ctx context.Context, req *filev1.UploadFileRequest) (*filev1.UploadFileResponse, error) {
	if err := validateMsg(ctx, req); err != nil {
		return nil, err
	}
	m, err := s.biz.Upload(ctx, req.GetFileName(), req.GetFileDirectory(), req.GetContent())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &filev1.UploadFileResponse{File: convert.FileToPB(m)}, nil
}

// DownloadFile proto bytes 语义的下载（gRPC 面；REST 面的字节流入口见
// MountSpecialRoutes——原始字节流 + Content-Disposition 不经 protojson）。
func (s *fileService) DownloadFile(ctx context.Context, req *filev1.DownloadFileRequest) (*filev1.DownloadFileResponse, error) {
	m, data, err := s.biz.Download(ctx, req.GetId())
	if err != nil {
		return nil, mapBizErr(err)
	}
	return &filev1.DownloadFileResponse{Content: data, FileName: m.FileName, MimeType: m.MimeType}, nil
}

// MountSpecialRoutes 把两条手写逃生口路由挂上组（multipart 上传 / 字节流
// 下载）。与生成绑定共用同一挂载组（组级三件套中间件一致）。
func (s *fileService) MountSpecialRoutes(g *gingonic.RouterGroup) {
	// POST /v1/file/upload：multipart/form-data。
	g.POST("/v1/file/upload", func(c *gingonic.Context) {
		// 请求体硬上限（含 chunked 传输）：biz 的 MaxUploadSize 校验在整包读入
		// 之后，恶意大包会先吃满内存/临时盘；multipart 头声明的 part 大小经
		// fh.Size 预检提前拒绝，MaxBytesReader 兜底无 Content-Length 的流式场景
		//（余量容纳 multipart boundary 等框架开销）。
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, filebiz.MaxUploadSize+1<<20)
		fh, err := c.FormFile("file")
		if err != nil {
			bindErr(c, err)
			return
		}
		if fh.Size > filebiz.MaxUploadSize {
			// 与 biz.Upload 的超限校验同 reason（file/upload_too_large），预检与
			// 落地校验对外一个稳定标识。
			web.ErrorResponse(c, berrors.BadRequest(filebiz.ReasonUploadTooLarge))
			return
		}
		f, err := fh.Open()
		if err != nil {
			bindErr(c, err)
			return
		}
		defer func() { _ = f.Close() }()

		content, err := io.ReadAll(f)
		if err != nil {
			bindErr(c, err)
			return
		}

		m, err := s.biz.Upload(c.Request.Context(), fh.Filename, c.PostForm("directory"), content)
		if err != nil {
			writeBizErr(c, err)
			return
		}
		opts := append(PBJSONOpts(), web.WithStatusCode(http.StatusCreated))
		web.WriteProtoResponse(c, &filev1.UploadFileResponse{File: convert.FileToPB(m)}, nil, opts...)
	})

	// GET /v1/file/:id/download：原始字节流（Content-Disposition + 二进制 mime）。
	g.GET("/v1/file/:id/download", func(c *gingonic.Context) {
		m, data, err := s.biz.Download(c.Request.Context(), c.Param("id"))
		if err != nil {
			writeBizErr(c, err)
			return
		}
		mime := m.MimeType
		if mime == "" {
			mime = "application/octet-stream"
		}
		c.Header("Content-Disposition", `attachment; filename="`+url.PathEscape(m.FileName)+`"`)
		c.Data(http.StatusOK, mime, data)
	})
}
