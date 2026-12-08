import * as jestDomMatchers from '@testing-library/jest-dom/matchers';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

declare module '@vitest/expect' {
  interface Matchers<T = any> {
    toBeInTheDocument(): void;
  }
}

expect.extend(jestDomMatchers);

vi.mock('@/features/store/useErp', () => ({
  useErp: () => ({
    accessToken: 'test-token-123456',
    activeCompanyId: 'comp-1',
    timezone: 'UTC',
    db: {
      settings: {
        companyName: 'Acme Industrial Ltd',
        currentUserRole: 'Owner',
        automation: {
          lastEvaluatedAt: null,
        },
      },
    },
    refreshWorkspace: vi.fn().mockResolvedValue(undefined),
    pushToast: vi.fn(),
  }),
}));

import { IntegrationsPanel } from '@/features/settings/IntegrationsPanel';

describe('IntegrationsPanel real probe & endpoint verification', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('calls /api/v1/integrations/dashboard (not duplicated /api/v1/api/v1) and never shows Connected when down/unconfigured', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          infrastructure: {
            status: 'degraded',
            service: 'salesflow-api',
            version: '0.1.0',
            environment: 'test',
            timestamp: '2026-12-08T12:00:00Z',
            dependencies: {
              postgres: {
                status: 'down',
                latencyMs: null,
                detail: 'DATABASE_URL is not configured.',
              },
              redis: {
                status: 'unconfigured',
                latencyMs: null,
                detail: 'REDIS_URL is not configured.',
              },
            },
          },
          connections: [
            {
              provider: 'GOOGLE_CONTACTS',
              configuredInEnv: false,
              status: 'NOT_CONFIGURED',
              accountEmail: null,
              displayName: null,
              scopes: [],
              lastVerifiedAt: null,
              lastSyncAt: null,
              lastError: null,
            },
            {
              provider: 'GMAIL',
              configuredInEnv: false,
              status: 'NOT_CONFIGURED',
              accountEmail: null,
              displayName: null,
              scopes: [],
              lastVerifiedAt: null,
              lastSyncAt: null,
              lastError: null,
            },
            {
              provider: 'SMTP',
              configuredInEnv: true,
              status: 'DISCONNECTED',
              accountEmail: null,
              displayName: null,
              scopes: [],
              lastVerifiedAt: null,
              lastSyncAt: null,
              lastError: null,
            },
          ],
          syncLogs: [],
          googleRedirectUri: 'http://localhost:4000/api/v1/integrations/google/callback',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<IntegrationsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Supabase PostgreSQL')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(requestedUrl).toMatch(/\/api\/v1\/integrations\/dashboard$/);
    expect(requestedUrl).not.toContain('/api/v1/api/v1');

    expect(screen.getAllByText('Unavailable')).toHaveLength(2);
    expect(screen.getAllByText('Credentials Missing')).toHaveLength(2);
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
    expect(screen.queryByText('Connected (Verified)')).not.toBeInTheDocument();
  });
});
