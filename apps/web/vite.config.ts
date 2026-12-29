import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the same build run at any address, such as a GitHub
  // Pages project folder.
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  // The source is public, so whoever opens the developer tools may as well read it.
  build: { target: 'es2023', chunkSizeWarningLimit: 1000, sourcemap: true },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
