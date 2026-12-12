#!/usr/bin/env node
/**
 * Unified Single-Origin Production Server for SalesFlow ERP
 *
 * Serves BOTH the NestJS API (`/api/v1/*`) and the Next.js Web App (`/*`) on one
 * HTTP port (`process.env.PORT || 3000`) — ideal for single-service Node.js hosts
 * like Hostinger hPanel while remaining 100% compatible with separate API/Web deploys.
 */

import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT_DIR, 'apps/web');
const API_ENTRY = path.join(ROOT_DIR, 'apps/api/dist/main.js');

const requireFromRoot = createRequire(path.join(ROOT_DIR, 'package.json'));
const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'));

async function start() {
  // Tell Next.js runtime config to use same-origin API calls (/api/v1/*)
  process.env.SALESFLOW_UNIFIED_SERVER = 'true';
  const port = Number(process.env.PORT || process.env.WEB_PORT || 3000);
  const host = process.env.HOST || undefined;

  // 1. Initialize NestJS API application in-process
  const apiModule = requireFromRoot(API_ENTRY);
  if (typeof apiModule.createApiApp !== 'function') {
    throw new Error(
      `Expected createApiApp() export in ${API_ENTRY}. Run "npm run build" first.`,
    );
  }
  const apiApp = await apiModule.createApiApp({ autoInit: true });
  const apiHandler = apiApp.getHttpAdapter().getInstance();

  // 2. Initialize Next.js production server in-process
  const next = requireFromWeb('next');
  const nextApp = next({
    dev: false,
    dir: WEB_DIR,
    ...(host ? { hostname: host } : {}),
    port,
  });
  await nextApp.prepare();
  const nextHandler = nextApp.getRequestHandler();

  const swaggerEnabled =
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_SWAGGER === 'true';

  // 3. Single HTTP server routing /api/v1/* -> NestJS and everything else -> Next.js
  const server = http.createServer((req, res) => {
    const reqUrl = req.url || '/';
    const isApiRoute =
      reqUrl === '/api/v1' ||
      reqUrl.startsWith('/api/v1/') ||
      reqUrl.startsWith('/api/v1?') ||
      (swaggerEnabled &&
        (reqUrl === '/api/docs' ||
          reqUrl.startsWith('/api/docs/') ||
          reqUrl.startsWith('/api/docs-json')));

    if (isApiRoute) {
      apiHandler(req, res);
      return;
    }

    nextHandler(req, res).catch((err) => {
      console.error('Next.js request handler error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('Internal Server Error');
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    if (host) {
      server.listen(port, host, () => resolve());
    } else {
      server.listen(port, () => resolve());
    }
  });

  console.log(
    `SalesFlow ERP unified server listening on port ${port} (Next.js + NestJS /api/v1)`,
  );

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down SalesFlow ERP...`);
    server.close();
    await Promise.allSettled([nextApp.close(), apiApp.close()]);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start SalesFlow ERP unified server:', err);
  process.exit(1);
});
