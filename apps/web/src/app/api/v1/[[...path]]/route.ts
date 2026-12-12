import { existsSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ExpressHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
) => void;

declare global {
  var __salesflowInternalApiPortPromise: Promise<number> | undefined;
}

function resolveApiEntry(): string {
  const cwd = process.cwd();
  const candidates = [
    path.resolve(cwd, '../api/dist/main.js'),
    path.resolve(cwd, 'apps/api/dist/main.js'),
    path.resolve(cwd, '../../apps/api/dist/main.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Compiled NestJS API entry not found (checked: ${candidates.join(', ')}). Run "npm run build" from the repository root.`,
  );
}

function loadNodeModuleDynamic(modulePath: string): unknown {
  // Uses Node's built-in module loader at runtime so webpack never tries to
  // bundle the compiled NestJS dist tree into Next.js server chunks.
  const builtinModule = (
    process as unknown as {
      getBuiltinModule?: (id: string) => {
        createRequire: (filename: string) => (id: string) => unknown;
        _resolveFilename?: (
          request: string,
          parent: unknown,
          isMain: boolean,
          options: unknown,
        ) => string;
      };
    }
  ).getBuiltinModule?.('node:module');

  // Ensure workspace package `@salesflow/shared-types` resolves cleanly even if
  // a deployment packager strips workspace symlinks from `node_modules/@salesflow/`.
  const repoRoot = path.resolve(path.dirname(modulePath), '../../..');
  const sharedTypesEntry = path.join(
    repoRoot,
    'packages/shared-types/dist/index.js',
  );
  if (
    builtinModule?._resolveFilename &&
    existsSync(sharedTypesEntry) &&
    !(globalThis as Record<string, unknown>).__salesflowSharedTypesPatched
  ) {
    const origResolve = builtinModule._resolveFilename.bind(builtinModule);
    builtinModule._resolveFilename = function (
      request: string,
      parent: unknown,
      isMain: boolean,
      options: unknown,
    ) {
      if (request === '@salesflow/shared-types') {
        return sharedTypesEntry;
      }
      return origResolve(request, parent, isMain, options);
    };
    (globalThis as Record<string, unknown>).__salesflowSharedTypesPatched = true;
  }

  if (builtinModule?.createRequire) {
    const rootPkg = path.resolve(repoRoot, 'package.json');
    const req = builtinModule.createRequire(
      existsSync(rootPkg) ? rootPkg : modulePath,
    );
    return req(modulePath);
  }

  // Fallback for Node runtimes without process.getBuiltinModule
  const dynamicRequire = new Function('p', 'return require(p)') as (
    p: string,
  ) => unknown;
  return dynamicRequire(modulePath);
}

async function getInternalApiPort(): Promise<number> {
  if (!globalThis.__salesflowInternalApiPortPromise) {
    globalThis.__salesflowInternalApiPortPromise = (async () => {
      const apiEntry = resolveApiEntry();
      const apiModule = loadNodeModuleDynamic(apiEntry) as {
        createApiApp?: (opts?: { autoInit?: boolean }) => Promise<{
          getHttpAdapter: () => { getInstance: () => ExpressHandler };
        }>;
      };
      if (typeof apiModule.createApiApp !== 'function') {
        throw new Error(`Expected createApiApp export in ${apiEntry}.`);
      }
      // In single-node embedded Next.js mode (e.g. Hostinger), allow booting core
      // PostgreSQL ERP routes if REDIS_URL is not provisioned yet; /health still
      // reports Redis truthfully as unconfigured and worker-ping returns 503.
      if (!process.env.REDIS_URL?.trim() && !process.env.ALLOW_WITHOUT_REDIS?.trim()) {
        process.env.ALLOW_WITHOUT_REDIS = 'true';
      }
      const app = await apiModule.createApiApp({ autoInit: true });
      const expressHandler = app.getHttpAdapter().getInstance();

      const server = http.createServer(expressHandler);
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const address = server.address() as AddressInfo;
      return address.port;
    })().catch((err) => {
      globalThis.__salesflowInternalApiPortPromise = undefined;
      throw err;
    });
  }
  return globalThis.__salesflowInternalApiPortPromise;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

async function proxyToEmbeddedApi(request: Request): Promise<Response> {
  try {
    const port = await getInternalApiPort();
    const incomingUrl = new URL(request.url);
    const targetUrl = `http://127.0.0.1:${port}${incomingUrl.pathname}${incomingUrl.search}`;

    const forwardHeaders = new Headers();
    request.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        forwardHeaders.set(key, value);
      }
    });
    forwardHeaders.set('x-forwarded-host', incomingUrl.host);
    forwardHeaders.set(
      'x-forwarded-proto',
      incomingUrl.protocol.replace(':', ''),
    );

    const hasBody =
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      request.body !== null;
    const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      ...(bodyBuffer && bodyBuffer.byteLength > 0 ? { body: bodyBuffer } : {}),
      redirect: 'manual',
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        responseHeaders.append(key, value);
      }
    });

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    const detail =
      err instanceof Error
        ? err.message
        : 'Failed to initialize embedded SalesFlow API.';
    return new Response(
      JSON.stringify({
        type: 'https://salesflow.erp/errors/api-boot-failed',
        title: 'API Service Unavailable',
        status: 503,
        detail,
        instance: new URL(request.url).pathname,
      }),
      {
        status: 503,
        headers: { 'content-type': 'application/problem+json' },
      },
    );
  }
}

export const GET = proxyToEmbeddedApi;
export const POST = proxyToEmbeddedApi;
export const PATCH = proxyToEmbeddedApi;
export const PUT = proxyToEmbeddedApi;
export const DELETE = proxyToEmbeddedApi;
export const HEAD = proxyToEmbeddedApi;
export const OPTIONS = proxyToEmbeddedApi;
