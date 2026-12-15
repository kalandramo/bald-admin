/// <reference types="vitest/config" />

import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Configuring Vite: https://vite.dev/config
export default defineConfig({
  resolve: {
    alias: {
      // @ 符号指向 src 目录
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    // 与 frontend/ 同口径：接口反代到本地 bald-admin（:8080）。
    //
    // **SSE 不在此代理**：它跑在独立端口（契约 server.sse.addr，示例默认 :8090）。
    // 曾试过加一条 "/events" 代理，实测**不工作**——同一请求直连 :8090 立即
    // `200 text/event-stream`，经 vite 代理则拿不到任何响应头（连接挂起，直到
    // 客户端超时）。所以这里不写代理，改由 `VITE_SSE_BASE_URL` 指向绝对地址直连。
    //
    // 直连能成立的前提是 SSE 服务自己的 CORS：预检返回
    // `Access-Control-Allow-Headers: Content-Type, Authorization, X-Token, Last-Event-ID`
    // 与 `Access-Control-Allow-Origin: *`（凭据走 Authorization 头，不依赖 Cookie，
    // 所以通配来源可用）。部署要跨源暴露 SSE 时，这组头是必要条件。
    proxy: {
      "/v1": { target: "http://localhost:8080", changeOrigin: true },
      "/admin/v1": { target: "http://localhost:8080", changeOrigin: true }
    }
  },
  build: {
    // 3D 场景单独成块，大盘首屏不等它
    chunkSizeWarningLimit: 1024
  },
  plugins: [
    react(),
    tailwindcss()
  ],
  // Configuring Vitest: https://vitest.dev/config
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"]
  }
})
