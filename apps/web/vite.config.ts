// OfficeForge Suite - by Arpit Mishra (https://arpitmishra.online)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // Tauri (Phase 5) expects a fixed dev port and must not have its logs cleared.
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    // In development the conversion engine runs on port 8000 (see services/converter-api).
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true, rewrite: (path) => path.replace(/^\/api/, '') } },
  },
  build: { target: 'es2022', sourcemap: false },
});
