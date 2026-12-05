import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const apiRoot = path.resolve(import.meta.dirname, '..');
const distEntry = path.join(apiRoot, 'dist', 'main.js');
const bundledTemp = path.join(apiRoot, 'dist', 'main.bundle.cjs');

if (!fs.existsSync(distEntry)) {
  throw new Error(`Expected compiled Nest entrypoint at ${distEntry}`);
}

await esbuild.build({
  entryPoints: [distEntry],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: bundledTemp,
  sourcemap: true,
  banner: {
    js: "var __salesflowImportMetaUrl = require('node:url').pathToFileURL(__filename).href;",
  },
  define: {
    'import.meta.url': '__salesflowImportMetaUrl',
    'import.meta.dirname': '__dirname',
    'import.meta.filename': '__filename',
  },
  // Keep Prisma, Pino transport/worker threads, Express/Redis/BullMQ CJS deps,
  // and optional NestJS adapter peer dependencies external; inline all ESM-only
  // packages (@nestjs/* v12, jose, zod, etc.) so CJS loaders never hit ERR_REQUIRE_ESM.
  external: [
    '@prisma/client',
    '.prisma/client',
    'pino',
    'pino-http',
    'pino-pretty',
    'thread-stream',
    'bullmq',
    'ioredis',
    'express',
    'compression',
    'cookie-parser',
    'helmet',
    'swagger-ui-dist',
    'swagger-ui-dist/absolute-path.js',
    '@nestjs/microservices',
    '@nestjs/microservices/microservices-module',
    '@nestjs/websockets',
    '@nestjs/websockets/socket-module',
    'class-transformer/storage',
    '@fastify/static',
    'cache-manager',
    '@mikro-orm/core',
    '@nestjs/axios',
    '@nestjs/mongoose',
    '@nestjs/sequelize',
    '@nestjs/typeorm',
  ],
  logLevel: 'warning',
});

fs.renameSync(bundledTemp, distEntry);
if (fs.existsSync(`${bundledTemp}.map`)) {
  fs.renameSync(`${bundledTemp}.map`, `${distEntry}.map`);
}
console.log('[api:build] Bundled dist/main.js cleanly for Node/Vercel CJS compatibility.');
