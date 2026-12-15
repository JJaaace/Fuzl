import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  // Tests and type checks rewrite every planning dist file. Watch the source
  // during development so compiling unchanged code cannot reset a draft.
  resolve: command === 'serve' ? {
    alias: { '@fuzl/planning': fileURLToPath(new URL('../../packages/planning/src/index.ts', import.meta.url)) },
  } : undefined,
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
}));
