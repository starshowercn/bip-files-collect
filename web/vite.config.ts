import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 前端一律使用相对路径 /api，服务器 IP 变化无需改动前端。
// 本地开发时由该代理转发到本机后端；生产由 nginx 反向代理到后端端口。
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true }
    }
  },
  build: { outDir: 'dist', emptyOutDir: true }
})
