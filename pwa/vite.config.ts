import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The OpenUI agent lives on the device. During development we proxy /api to it
// so the browser sees one origin (no CORS, no mixed content).
const target = process.env.OPENUI_TARGET || 'http://192.168.0.1:9090';

const datadTarget = process.env.DATAD_TARGET;
const proxy = {
  '/api': { target, changeOrigin: true },
  ...(datadTarget ? {
    '^/datad/(?:state|auth/login)$': {
      target: datadTarget,
      changeOrigin: true,
      rewrite: (path: string) => path.slice('/datad'.length),
    },
  } : {}),
};

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  build: { outDir: 'dist', sourcemap: true },
});
