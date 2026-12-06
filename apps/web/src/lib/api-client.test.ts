import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildServerApiUrl,
  getPublicApiBaseUrl,
  getPublicApiRootUrl,
  getServerApiRootUrl,
} from './api-client.ts';

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    const value = overrides[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test('derives API root URL cleanly from versioned public API URL', () => {
  withEnv(
    {
      NEXT_PUBLIC_API_URL: 'http://localhost:4000/api/v1/',
      NEXT_PUBLIC_API_SAME_ORIGIN: undefined,
      VERCEL: undefined,
    },
    () => {
      assert.equal(getPublicApiBaseUrl(), 'http://localhost:4000/api/v1');
      assert.equal(getPublicApiRootUrl(), 'http://localhost:4000');
    },
  );
});

test('uses same-origin relative API base path in Vercel single-domain mode', () => {
  withEnv(
    {
      NEXT_PUBLIC_API_URL: undefined,
      NEXT_PUBLIC_API_SAME_ORIGIN: 'true',
      VERCEL: undefined,
    },
    () => {
      assert.equal(getPublicApiBaseUrl(), '/api/v1');
      assert.equal(getPublicApiRootUrl(), '');
    },
  );
});

test('uses localhost fallback when running outside Vercel without explicit API URL', () => {
  withEnv(
    {
      NEXT_PUBLIC_API_URL: undefined,
      NEXT_PUBLIC_API_SAME_ORIGIN: undefined,
      VERCEL: undefined,
    },
    () => {
      assert.equal(getPublicApiBaseUrl(), 'http://localhost:4000/api/v1');
      assert.equal(getPublicApiRootUrl(), 'http://localhost:4000');
    },
  );
});

test('prefers Vercel API_URL service binding for server-side API URL resolution', () => {
  withEnv(
    {
      API_URL: 'https://api-service.vercel.app/',
      API_INTERNAL_URL: 'http://api:4000',
      NEXT_PUBLIC_API_URL: 'https://public.example.com/api/v1',
      VERCEL: '1',
    },
    () => {
      assert.equal(getServerApiRootUrl(), 'https://api-service.vercel.app');
      assert.equal(
        buildServerApiUrl('/api/v1/auth/login'),
        'https://api-service.vercel.app/api/v1/auth/login',
      );
    },
  );

  withEnv(
    {
      API_URL: 'https://internal.vercel.app/edge',
      API_INTERNAL_URL: undefined,
      NEXT_PUBLIC_API_URL: undefined,
      VERCEL: '1',
    },
    () => {
      assert.equal(buildServerApiUrl('/api/health'), 'https://internal.vercel.app/edge/api/health');
    },
  );

  withEnv(
    {
      API_URL: undefined,
      API_INTERNAL_URL: 'http://api:4000',
      NEXT_PUBLIC_API_URL: undefined,
      VERCEL: undefined,
    },
    () => {
      assert.equal(getServerApiRootUrl(), 'http://api:4000');
      assert.equal(buildServerApiUrl('/api/v1/auth/refresh'), 'http://api:4000/api/v1/auth/refresh');
    },
  );

  withEnv(
    {
      API_URL: 'https://api-service.vercel.app/api/v1/',
      API_INTERNAL_URL: undefined,
      NEXT_PUBLIC_API_URL: undefined,
      VERCEL: '1',
    },
    () => {
      assert.equal(getServerApiRootUrl(), 'https://api-service.vercel.app');
      assert.equal(
        buildServerApiUrl('/api/v1/auth/oauth/google/callback'),
        'https://api-service.vercel.app/api/v1/auth/oauth/google/callback',
      );
    },
  );

  withEnv(
    {
      API_URL: undefined,
      API_INTERNAL_URL: undefined,
      NEXT_PUBLIC_API_URL: undefined,
      APP_WEB_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme.com',
      VERCEL: '1',
    },
    () => {
      assert.equal(getServerApiRootUrl(), 'https://erp.acme.com');
    },
  );

  withEnv(
    {
      API_URL: undefined,
      API_INTERNAL_URL: undefined,
      NEXT_PUBLIC_API_URL: undefined,
      APP_WEB_URL: 'https://erp.acme.com',
      VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme.com',
      VERCEL_URL: 'salesflow-preview.vercel.app',
      VERCEL: '1',
    },
    () => {
      assert.equal(getServerApiRootUrl(), 'https://salesflow-preview.vercel.app');
    },
  );
});
