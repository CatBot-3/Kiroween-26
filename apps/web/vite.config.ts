import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // Samples are imported from the repo's fixtures/ folder.
    fs: { allow: ['../..'] },
    proxy: {
      // Medium mode: the bridge runs separately (pnpm --filter @ghostline/bridge dev).
      '/api': 'http://localhost:8787',
    },
  },
  build: { target: 'es2022' },
  worker: { format: 'es' },
});
