import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { redactSensitiveData } from '../ai/security/sensitive-data-protector';

export interface CapturedErrorEvent {
  id: string;
  timestamp: string;
  source: 'HTTP_FILTER' | 'UNHANDLED_REJECTION' | 'UNCAUGHT_EXCEPTION' | 'MANUAL';
  severity: 'WARN' | 'ERROR' | 'FATAL';
  statusCode: number;
  code: string;
  message: string;
  requestId?: string;
  method?: string;
  path?: string;
  userId?: string;
  tenantId?: string;
}

export interface MonitoringSnapshot {
  service: string;
  environment: string;
  version: string;
  uptimeSeconds: number;
  webhookConfigured: boolean;
  slowRequestThresholdMs: number;
  requests: {
    total: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    slowRequests: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    maxLatencyMs: number;
  };
  errors: {
    capturedCount: number;
    recentErrors: CapturedErrorEvent[];
  };
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  generatedAt: string;
}

@Injectable()
export class ErrorMonitoringService {
  private totalRequests = 0;
  private status2xx = 0;
  private status4xx = 0;
  private status5xx = 0;
  private slowRequests = 0;
  private totalLatencyMs = 0;
  private maxLatencyMs = 0;
  private capturedErrorsTotal = 0;

  private readonly latencyWindow: number[] = [];
  private readonly recentErrors: CapturedErrorEvent[] = [];
  private readonly maxLatencyWindow = 500;
  private readonly maxErrorBuffer = 50;

  constructor(
    @Optional()
    @InjectPinoLogger(ErrorMonitoringService.name)
    private readonly logger: PinoLogger | undefined,
    @Optional()
    private readonly appConfig: AppConfigService | undefined,
  ) {}

  recordHttpRequest(params: {
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
    requestId?: string;
    userId?: string;
    tenantId?: string;
  }): void {
    const duration = Math.max(0, Math.round(params.durationMs));
    this.totalRequests += 1;
    this.totalLatencyMs += duration;
    if (duration > this.maxLatencyMs) {
      this.maxLatencyMs = duration;
    }

    this.latencyWindow.push(duration);
    if (this.latencyWindow.length > this.maxLatencyWindow) {
      this.latencyWindow.shift();
    }

    if (params.statusCode >= 500) {
      this.status5xx += 1;
    } else if (params.statusCode >= 400) {
      this.status4xx += 1;
    } else {
      this.status2xx += 1;
    }

    const threshold = this.appConfig?.slowRequestThresholdMs ?? 1000;
    if (duration >= threshold) {
      this.slowRequests += 1;
      this.logger?.warn(
        {
          event: 'http.slow_request',
          requestId: params.requestId,
          method: params.method,
          path: params.path,
          statusCode: params.statusCode,
          durationMs: duration,
          thresholdMs: threshold,
          tenantId: params.tenantId,
          userId: params.userId,
        },
        `Slow request detected (${duration}ms >= ${threshold}ms): ${params.method} ${params.path}`,
      );
    }
  }

  captureException(params: {
    error: unknown;
    source: CapturedErrorEvent['source'];
    severity?: CapturedErrorEvent['severity'];
    statusCode?: number;
    code?: string;
    requestId?: string;
    method?: string;
    path?: string;
    userId?: string;
    tenantId?: string;
  }): CapturedErrorEvent {
    const rawMsg =
      params.error instanceof Error
        ? params.error.message
        : typeof params.error === 'string'
          ? params.error
          : 'Unexpected internal error';
    const sanitized = redactSensitiveData(rawMsg).redacted.slice(0, 400);

    const statusCode = params.statusCode ?? 500;
    const severity: CapturedErrorEvent['severity'] =
      params.severity ?? (statusCode >= 500 ? 'ERROR' : 'WARN');

    const evt: CapturedErrorEvent = {
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      source: params.source,
      severity,
      statusCode,
      code: params.code ?? 'INTERNAL_SERVER_ERROR',
      message: sanitized,
      requestId: params.requestId,
      method: params.method,
      path: params.path,
      userId: params.userId,
      tenantId: params.tenantId,
    };

    this.capturedErrorsTotal += 1;
    this.recentErrors.unshift(evt);
    if (this.recentErrors.length > this.maxErrorBuffer) {
      this.recentErrors.pop();
    }

    this.logger?.error(
      {
        event: 'error_monitoring.captured',
        errorEventId: evt.id,
        source: evt.source,
        severity: evt.severity,
        statusCode: evt.statusCode,
        code: evt.code,
        requestId: evt.requestId,
        method: evt.method,
        path: evt.path,
        tenantId: evt.tenantId,
      },
      `[${evt.source}] ${evt.code}: ${evt.message}`,
    );

    const webhookUrl = this.appConfig?.errorMonitoringWebhookUrl;
    if (webhookUrl && severity !== 'WARN') {
      void this.forwardWebhookAlert(webhookUrl, evt);
    }

    return evt;
  }

  private async forwardWebhookAlert(webhookUrl: string, event: CapturedErrorEvent): Promise<void> {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          service: this.appConfig?.appName ?? 'SalesFlow ERP API',
          environment: this.appConfig?.nodeEnv ?? 'unknown',
          version: this.appConfig?.appVersion ?? '0.1.0',
          event,
        }),
        signal: AbortSignal.timeout(2500),
      });
    } catch {
      // Never allow monitoring sink delivery failures to destabilize application requests
    }
  }

  getSnapshot(): MonitoringSnapshot {
    const sorted = [...this.latencyWindow].sort((a, b) => a - b);
    const p95Index = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
    const p95LatencyMs = sorted.length > 0 ? sorted[p95Index]! : 0;
    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(2));

    return {
      service: this.appConfig?.appName ?? 'SalesFlow ERP API',
      environment: this.appConfig?.nodeEnv ?? process.env.NODE_ENV ?? 'development',
      version: this.appConfig?.appVersion ?? '0.1.0',
      uptimeSeconds: Math.floor(process.uptime()),
      webhookConfigured: Boolean(this.appConfig?.errorMonitoringWebhookUrl),
      slowRequestThresholdMs: this.appConfig?.slowRequestThresholdMs ?? 1000,
      requests: {
        total: this.totalRequests,
        status2xx: this.status2xx,
        status4xx: this.status4xx,
        status5xx: this.status5xx,
        slowRequests: this.slowRequests,
        avgLatencyMs:
          this.totalRequests > 0 ? Number((this.totalLatencyMs / this.totalRequests).toFixed(2)) : 0,
        p95LatencyMs,
        maxLatencyMs: this.maxLatencyMs,
      },
      errors: {
        capturedCount: this.capturedErrorsTotal,
        recentErrors: [...this.recentErrors],
      },
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
      },
      generatedAt: new Date().toISOString(),
    };
  }
}
