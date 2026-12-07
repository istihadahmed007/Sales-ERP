import { Controller, Get, Headers, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type {
  HealthStatusResponse,
  WorkerPingResponse,
} from '@salesflow/shared-types';
import { HealthService } from './health.service';

@ApiTags('Health & Infrastructure')
@Controller('v1/health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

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
  @ApiOperation({
    summary: 'Enqueue a BullMQ verification job',
    description:
      'Queues a real system-health job in Redis for processing by the BullMQ worker.',
  })
  @ApiResponse({ status: 201, description: 'BullMQ job queued' })
  @ApiResponse({ status: 503, description: 'Redis queue unconfigured or offline' })
  async triggerWorkerPing(
    @Headers('x-request-id') requestId?: string,
  ): Promise<WorkerPingResponse> {
    return this.healthService.enqueueWorkerPing(requestId);
  }
}
