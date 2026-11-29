import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // 部署在 digital-art-works 合集子路径下，使用相对路径保证资源可解析
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    watch: {
      // 显式排除大体积图文灵感归档，防止文件监听拖慢开发体验
      ignored: ['**/docxs/**', '**/.workbuddy/**'],
    },
  },
});
