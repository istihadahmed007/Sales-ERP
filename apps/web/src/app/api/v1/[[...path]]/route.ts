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

const API_BOOT_TIMEOUT_MS = 15_000;
const API_REQUEST_TIMEOUT_MS = 20_000;

async function getInternalApiPort(): Promise<number> {
  if (!globalThis.__salesflowInternalApiPortPromise) {
    let phase = 'resolving API entry';
    const bootTask = (async () => {
      const apiEntry = resolveApiEntry();
      phase = 'loading compiled API module';
      const apiModule = loadNodeModuleDynamic(apiEntry) as {
        createApiApp?: (opts?: { autoInit?: boolean }) => Promise<{
          getHttpAdapter: () => { getInstance: () => ExpressHandler };
        }>;
      };
      if (typeof apiModule.createApiApp !== 'function') {
        throw new Error(`Expected createApiApp export in ${apiEntry}.`);
      }
      // In single-node embedded Next.js mode (e.g. Hostinger), allow booting core
      // PostgreSQL ERP routes without Redis and disable in-process background
      // workers/schedulers unless explicitly opted in.
      if (!process.env.REDIS_URL?.trim() && !process.env.ALLOW_WITHOUT_REDIS?.trim()) {
        process.env.ALLOW_WITHOUT_REDIS = 'true';
      }
      if (!process.env.ENABLE_WORKERS?.trim()) {
        process.env.ENABLE_WORKERS = 'false';
      }
      if (!process.env.ENABLE_SCHEDULER?.trim()) {
        process.env.ENABLE_SCHEDULER = 'false';
      }

      phase = 'initializing NestJS API application';
      const app = await apiModule.createApiApp({ autoInit: true });
      const expressHandler = app.getHttpAdapter().getInstance();

      phase = 'binding internal loopback listener';
      const server = http.createServer(expressHandler);
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve());
      });
      const address = server.address() as AddressInfo;
      return address.port;
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutTask = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new Error(
            `Embedded SalesFlow API startup timed out after ${API_BOOT_TIMEOUT_MS / 1000}s while ${phase}.`,
          ),
        );
      }, API_BOOT_TIMEOUT_MS);
      timer.unref?.();
    });

    globalThis.__salesflowInternalApiPortPromise = Promise.race([
      bootTask,
      timeoutTask,
    ])
      .finally(() => {
        if (timer) clearTimeout(timer);
      })
      .catch((err) => {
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

function forwardLoopbackHttp(options: {
  port: number;
  pathWithQuery: string;
  method: string;
  headers: Record<string, string>;
  body?: Buffer;
}): Promise<{
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        path: options.pathWithQuery,
        method: options.method,
        headers: options.headers,
        timeout: API_REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 502,
            statusText: res.statusMessage ?? '',
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
        res.on('error', reject);
      },
    );

    req.on('timeout', () => {
      req.destroy(
        new Error(
          `Embedded SalesFlow API request timed out after ${API_REQUEST_TIMEOUT_MS / 1000}s (${options.method} ${options.pathWithQuery}). Check DATABASE_URL connectivity.`,
        ),
      );
    });
    req.on('error', reject);

    if (options.body && options.body.length > 0) {
      req.write(options.body);
    }
    req.end();
  });
}

async function proxyToEmbeddedApi(request: Request): Promise<Response> {
  try {
    const port = await getInternalApiPort();
    const incomingUrl = new URL(request.url);
    const pathWithQuery = `${incomingUrl.pathname}${incomingUrl.search}`;

    const forwardHeaders: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (!HOP_BY_HOP_HEADERS.has(lower)) {
        forwardHeaders[lower] = value;
      }
    });
    forwardHeaders['x-forwarded-host'] = incomingUrl.host;
    forwardHeaders['x-forwarded-proto'] = incomingUrl.protocol.replace(':', '');

    const hasBody =
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      request.body !== null;
    const bodyBuffer = hasBody
      ? Buffer.from(await request.arrayBuffer())
      : undefined;
    if (bodyBuffer && bodyBuffer.length > 0) {
      forwardHeaders['content-length'] = String(bodyBuffer.length);
    }

    const upstream = await forwardLoopbackHttp({
      port,
      pathWithQuery,
      method: request.method,
      headers: forwardHeaders,
      body: bodyBuffer,
    });

    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(upstream.headers)) {
      if (value === undefined || HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          responseHeaders.append(key, item);
        }
      } else {
        responseHeaders.set(key, value);
      }
    }

    const responseBody =
      request.method === 'HEAD' || upstream.status === 204 || upstream.status === 304
        ? null
        : new Uint8Array(upstream.body);

    return new Response(responseBody, {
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
