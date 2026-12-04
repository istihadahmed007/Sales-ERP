import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicApiBaseUrl, getPublicApiRootUrl } from './api-client.ts';

test('derives API root URL cleanly from versioned public API URL', () => {
  process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000/api/v1';
  assert.equal(getPublicApiBaseUrl(), 'http://localhost:4000/api/v1');
  assert.equal(getPublicApiRootUrl(), 'http://localhost:4000');
});
