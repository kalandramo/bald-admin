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
    // 与 frontend/ 同口径：接口反代到本地 bald-admin（:8080）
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
