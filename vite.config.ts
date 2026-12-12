import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleAgentChat } from './server/agentChatHandler';
import { handleDeepAudit } from './server/deepAuditHandler';

/** 本地 Vite 开发代理：与 Vercel Edge / EdgeOne Functions 共用同一个 handler。 */
function deepAuditDevProxy(env: Record<string, string | undefined>): Plugin {
  return {
    name: 'vibelens-deep-audit-dev-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/agent-chat', async (req, res, next) => {
        if (!req.method || !['POST', 'OPTIONS'].includes(req.method)) {
          next();
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(','));
          }
          const url = `http://${req.headers.host ?? '127.0.0.1'}${req.url ?? '/api/agent-chat'}`;
          const response = await handleAgentChat(
            new Request(url, {
              method: req.method,
              headers,
              body: req.method === 'OPTIONS' ? undefined : Buffer.concat(chunks),
            }),
          );
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, message: '中继调用失败' }));
        }
      });
      server.middlewares.use('/api/deep-audit', async (req, res, next) => {
        if (!req.method || !['GET', 'POST', 'OPTIONS'].includes(req.method)) {
          next();
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(','));
          }
          const url = `http://${req.headers.host ?? '127.0.0.1'}${req.url ?? '/api/deep-audit'}`;
          const response = await handleDeepAudit(
            new Request(url, {
              method: req.method,
              headers,
              body: req.method === 'GET' || req.method === 'OPTIONS' ? undefined : Buffer.concat(chunks),
            }),
            env,
          );
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, code: 'proxy_error' }));
        }
      });
    },
  };
}

function offlineAssets(): Plugin {
  return {
    name: 'vibelens-offline-assets',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter((name) => name.startsWith('assets/')).sort();
      const template = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8');
      const revision = createHash('sha256').update(assets.join('|')).update(template)
        .update(readFileSync(new URL('./index.html', import.meta.url))).digest('hex').slice(0, 16);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: template
        .replace('const ASSETS = [];', `const ASSETS = ${JSON.stringify(assets)};`)
        .replace("'development'", JSON.stringify(revision)) });
    },
  };
}

// base './' 保证 TRAE 一键部署与任意子路径静态托管共用同一份产物。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    plugins: [react(), deepAuditDevProxy({ ...process.env, ...env }), offlineAssets()],
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
    },
    worker: {
      format: 'es',
    },
    server: {
      port: 5173,
      watch: {
        // 截图、会话与打包产物不属于源码；避免 Windows 文件锁把开发服务器打断。
        ignored: ['**/.screenshots/**', '**/.zwork/**', '**/release/**', '**/dist/**'],
      },
    },
    optimizeDeps: {
      noDiscovery: true,
      include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'zustand', 'fflate', '@babel/parser'],
    },
    preview: {
      port: 4173,
    },
  };
});
