import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

const disableSsl = process.env.VITE_NO_SSL === '1';

export default defineConfig({
  base: './',
  plugins: disableSsl ? [] : [basicSsl()],
  server: {
    host: true,
    port: disableSsl ? 5175 : 5174,
    strictPort: false,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    target: 'es2022',
  },
});
