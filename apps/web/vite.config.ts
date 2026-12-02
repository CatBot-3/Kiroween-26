import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// `vite --mode https` (pnpm dev:https): self-signed HTTPS on the LAN, so a phone
// can open /tty and use its microphone (getUserMedia needs a secure context).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'https' ? [basicSsl()] : [])],
  server: {
    host: mode === 'https' ? true : undefined,
    // Samples are imported from the repo's fixtures/ folder.
    fs: { allow: ['../..'] },
    proxy: {
      // Medium mode: the bridge runs separately (pnpm bridge).
      '/api': 'http://localhost:8787',
    },
  },
  build: { target: 'es2022' },
  worker: { format: 'es' },
}));
