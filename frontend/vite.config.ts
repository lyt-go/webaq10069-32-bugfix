import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { scriptFixturePlugin } from './src/plugins/script-fixture'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
// scriptFixturePlugin 把 backend/runtime 的旧/新版真实脚本夹具挂到 /runtime，
// 供版本更正工作流做 gzip/不压缩两次浏览器实测与同路径替换复查。
export default defineConfig({
  plugins: [vue(), scriptFixturePlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: false,
  },
})
