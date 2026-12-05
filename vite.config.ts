import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

const disableSsl = process.env.VITE_NO_SSL === '1';

/** Dev-only middleware receiving `.ardtrace.gz` captures from physical Quest 3 / Android tablets on LAN. */
function devTraceUploadPlugin(): Plugin {
  return {
    name: 'ar-dino-dev-trace-upload',
    configureServer(server) {
      server.middlewares.use('/api/dev-trace', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        const url = new URL(req.url ?? '/', 'http://localhost');
        const rawName = url.searchParams.get('name') ?? `trace_${Date.now()}.ardtrace.gz`;
        const safeName = basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const outDir = join(process.cwd(), 'tests/fixtures/traces');
          mkdirSync(outDir, { recursive: true });
          const outPath = join(outDir, safeName);
          writeFileSync(outPath, Buffer.concat(chunks));
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, path: `tests/fixtures/traces/${safeName}` }));
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: disableSsl ? [devTraceUploadPlugin()] : [basicSsl(), devTraceUploadPlugin()],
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
