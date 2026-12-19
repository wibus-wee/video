import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@engine': path.resolve(rootDir, 'src/engine'),
      '@studio': path.resolve(rootDir, 'src/studio'),
      '@projects': path.resolve(rootDir, 'projects'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [rootDir],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
