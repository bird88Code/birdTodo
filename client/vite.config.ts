import path from 'node:path';
import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** 把 public/sw.js 里的 __BUILD_ID__ 换成每次构建唯一的值，保证浏览器能拿到新的 Service Worker。 */
function serviceWorkerVersion(): Plugin {
  return {
    name: 'sw-build-id',
    apply: 'build',
    closeBundle() {
      const file = path.resolve(__dirname, '..', 'dist', 'web', 'sw.js');
      if (!fs.existsSync(file)) return;
      const source = fs.readFileSync(file, 'utf8');
      const buildId = Date.now().toString(36);
      fs.writeFileSync(file, source.replace(/__BUILD_ID__/g, buildId));
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, 'public'),
  plugins: [react(), serviceWorkerVersion()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'radix-ui': path.resolve(__dirname, 'src', 'lib', 'radix-ui.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:4000', changeOrigin: true },
      '/mcp': { target: 'http://127.0.0.1:4000', changeOrigin: true },
      '/healthz': { target: 'http://127.0.0.1:4000', changeOrigin: true },
    },
  },
  build: {
    outDir: path.resolve(__dirname, '..', 'dist', 'web'),
    emptyOutDir: true,
    sourcemap: false,
  },
});
