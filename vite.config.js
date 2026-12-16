import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Everything runs in the browser: no backend, no proxy. `base: './'` lets the built app sit in any folder or sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173 },
  preview: { port: 4173 },
});
