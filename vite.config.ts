import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The Gemini key is injected at build time from the environment, so the
  // standard AI Studio client bootstrap (`new GoogleGenAI({ apiKey: process.env.API_KEY })`)
  // works unchanged in the bundle.
  define: {
    'process.env.API_KEY': JSON.stringify(process.env.API_KEY ?? ''),
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
  },
});
