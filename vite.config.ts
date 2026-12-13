import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { SW_BUILD_VERSION_PLACEHOLDER } from './src/core/platform/pwaInstall.ts';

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

/**
 * Stamps a deterministic SHA-256 content hash of the entire built dist/ output
 * (HTML, hashed JS/CSS, .glb models, portraits, icons, manifest) into dist/sw.js.
 * Any redeploy that changes code OR unhashed 3D models/assets automatically produces
 * a byte-different sw.js and fresh CACHE_NAME, pruning stale caches and updating PWAs cleanly.
 */
function pwaBuildVersionPlugin(): Plugin {
  let outDir = 'dist';
  let rootDir = process.cwd();

  const collectFiles = (dir: string, acc: string[] = []): string[] => {
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const st = statSync(fullPath);
      if (st.isDirectory()) {
        collectFiles(fullPath, acc);
      } else if (st.isFile()) {
        acc.push(fullPath);
      }
    }
    return acc;
  };

  return {
    name: 'ar-dino-pwa-build-version',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
      outDir = config.build.outDir;
    },
    closeBundle() {
      const distPath = join(rootDir, outDir);
      const swPath = join(distPath, 'sw.js');
      const swSource = readFileSync(swPath, 'utf8');
      if (!swSource.includes(SW_BUILD_VERSION_PLACEHOLDER)) {
        throw new Error(
          `Expected ${SW_BUILD_VERSION_PLACEHOLDER} placeholder in ${swPath} for PWA cache busting.`,
        );
      }

      const files = collectFiles(distPath)
        .map((fullPath) => ({
          fullPath,
          relPosix: relative(distPath, fullPath).split(sep).join('/'),
        }))
        .filter((f) => f.relPosix !== 'sw.js' && f.relPosix !== '.nojekyll')
        .sort((a, b) => (a.relPosix < b.relPosix ? -1 : a.relPosix > b.relPosix ? 1 : 0));

      const hash = createHash('sha256');
      for (const file of files) {
        hash.update(file.relPosix);
        hash.update('\0');
        hash.update(readFileSync(file.fullPath));
        hash.update('\0');
      }
      const buildVersion = hash.digest('hex').slice(0, 12);
      const stamped = swSource.replaceAll(SW_BUILD_VERSION_PLACEHOLDER, buildVersion);
      writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: disableSsl
    ? [devTraceUploadPlugin(), pwaBuildVersionPlugin()]
    : [basicSsl(), devTraceUploadPlugin(), pwaBuildVersionPlugin()],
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
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return 'vendor-three';
          return undefined;
        },
      },
    },
  },
});
