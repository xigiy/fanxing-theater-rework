import { defineConfig } from 'vite';

// GitHub Pages 子路径部署：全部使用相对路径
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    rollupOptions: {
      input: {
        main: './index.html',
        output: './output.html',
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
});
