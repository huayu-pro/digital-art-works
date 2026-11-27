import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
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
