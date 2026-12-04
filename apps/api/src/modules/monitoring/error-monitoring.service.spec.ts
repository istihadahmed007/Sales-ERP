import { PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { ErrorMonitoringService } from './error-monitoring.service';

describe('ErrorMonitoringService', () => {
  const mockLogger = {
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as PinoLogger;

  const mockConfig = {
    appName: 'SalesFlow ERP API',
    nodeEnv: 'production',
    appVersion: '0.1.0',
    slowRequestThresholdMs: 250,
    errorMonitoringWebhookUrl: undefined,
  } as unknown as AppConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('tracks HTTP totals, status buckets, p95 latency, and logs slow requests', () => {
    const monitoring = new ErrorMonitoringService(mockLogger, mockConfig);

    monitoring.recordHttpRequest({ method: 'GET', path: '/api/v1/crm/leads', statusCode: 200, durationMs: 45 });
    monitoring.recordHttpRequest({ method: 'POST', path: '/api/v1/sales/orders', statusCode: 201, durationMs: 80 });
    monitoring.recordHttpRequest({ method: 'GET', path: '/api/v1/crm/parties', statusCode: 403, durationMs: 12 });
    monitoring.recordHttpRequest({ method: 'GET', path: '/api/v1/accounting/reports/trial-balance', statusCode: 200, durationMs: 420 });

    const snap = monitoring.getSnapshot();
    expect(snap.requests.total).toBe(4);
    expect(snap.requests.status2xx).toBe(3);
    expect(snap.requests.status4xx).toBe(1);
    expect(snap.requests.status5xx).toBe(0);
    expect(snap.requests.slowRequests).toBe(1);
    expect(snap.requests.maxLatencyMs).toBe(420);
    expect(snap.requests.p95LatencyMs).toBe(420);
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });

  it('redacts sensitive tokens/emails inside captured error telemetry', () => {
    const monitoring = new ErrorMonitoringService(mockLogger, mockConfig);

    const captured = monitoring.captureException({
      error: new Error('Failure connecting admin@corp.example with sk-secret1234567890abcdef'),
      source: 'HTTP_FILTER',
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      requestId: 'req-500',
      method: 'POST',
      path: '/api/v1/sales/payments',
    });

    expect(captured.message).not.toContain('admin@corp.example');
    expect(captured.message).not.toContain('sk-secret1234567890abcdef');
    expect(captured.message).toContain('[REDACTED_EMAIL]');
    expect(captured.message).toContain('[REDACTED_SECRET]');

    const snap = monitoring.getSnapshot();
    expect(snap.errors.capturedCount).toBe(1);
    expect(snap.errors.recentErrors[0]?.requestId).toBe('req-500');
  });
});
