import {
  Controller,
  Get,
  Headers,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type {
  HealthStatusResponse,
  WorkerPingResponse,
} from '@salesflow/shared-types';
import { AuthGuard, CompanyGuard, RolesGuard } from '../auth/auth.guards';
import { Roles } from '../auth/auth.types';
import { HealthService } from './health.service';

@ApiTags('Health & Infrastructure')
@Controller('v1/health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({
    summary: 'Liveness probe',
    description: 'Returns 200 OK while the Node.js API process is alive.',
  })
  @ApiResponse({ status: 200, description: 'Process is live' })
  getLiveness() {
    return {
      status: 'ok' as const,
      service: 'salesflow-api',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Returns 200 OK when required dependencies (PostgreSQL, and Redis in production) are reachable; otherwise 503.',
  })
  @ApiResponse({ status: 200, description: 'Service is ready to serve traffic' })
  @ApiResponse({ status: 503, description: 'Service is not ready' })
  async getReadiness(): Promise<HealthStatusResponse> {
    const health = await this.healthService.getHealth();
    const isProd = process.env.NODE_ENV === 'production';
    const ready =
      health.dependencies.postgres.status === 'up' &&
      (!isProd || health.dependencies.redis.status === 'up');

    if (!ready) {
      throw new ServiceUnavailableException({
        type: 'https://salesflow.erp/errors/service-not-ready',
        title: 'Service Not Ready',
        detail:
          'One or more required dependencies (PostgreSQL or Redis) are unavailable.',
        dependencies: health.dependencies,
      });
    }
    return health;
  }

  @Get()
  @ApiOperation({
    summary: 'Probe PostgreSQL and Redis readiness',
    description:
      'Runs real PostgreSQL SELECT 1 and Redis PING probes without mocked results.',
  })
  @ApiResponse({
    status: 200,
    description: 'Dependency health report',
  })
  async getHealth(): Promise<HealthStatusResponse> {
    return this.healthService.getHealth();
  }

  @Post('worker-ping')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, CompanyGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  @ApiOperation({
    summary: 'Enqueue a BullMQ verification job',
    description:
      'Queues a real system-health job in Redis for processing by the BullMQ worker. Restricted to Owner/Admin.',
  })
  @ApiResponse({ status: 201, description: 'BullMQ job queued' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 503, description: 'Redis queue unconfigured or offline' })
  async triggerWorkerPing(
    @Headers('x-request-id') requestId?: string,
  ): Promise<WorkerPingResponse> {
    return this.healthService.enqueueWorkerPing(requestId);
  }
}
