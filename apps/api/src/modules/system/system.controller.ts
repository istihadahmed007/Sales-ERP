import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PlatformOperator } from '../../common/decorators/platform-operator.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { SkipTenantScope } from '../../common/decorators/require-permissions.decorator';
import { AppConfigService } from '../../config/app-config.service';
import { QueueService } from '../../infrastructure/queue/queue.service';
import { ErrorMonitoringService } from '../monitoring/error-monitoring.service';
import { EnqueuePingDto } from './dto/enqueue-ping.dto';

@ApiTags('System')
@Controller({ path: 'system', version: '1' })
export class SystemController {
  constructor(
    private readonly appConfig: AppConfigService,
    private readonly queueService: QueueService,
    private readonly errorMonitoring: ErrorMonitoringService,
  ) {}

  @Public()
  @Get('info')
  @ApiOperation({ summary: 'Return API runtime metadata and configuration summary' })
  @ApiResponse({ status: 200, description: 'Runtime info returned' })
  getInfo() {
    return {
      name: this.appConfig.appName,
      version: this.appConfig.appVersion,
      environment: this.appConfig.nodeEnv,
      apiVersion: this.appConfig.defaultVersion,
      workerEnabled: this.appConfig.workerEnabled,
      swaggerEnabled: this.appConfig.swaggerEnabled,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  @ApiBearerAuth()
  @SkipTenantScope()
  @PlatformOperator()
  @Get('queues')
  @ApiOperation({ summary: 'Inspect foundational BullMQ queue counts (platform operators only)' })
  getQueueMetrics() {
    return this.queueService.getSystemQueueMetrics();
  }

  @ApiBearerAuth()
  @SkipTenantScope()
  @PlatformOperator()
  @Get('monitoring')
  @ApiOperation({
    summary: 'Inspect runtime HTTP telemetry, latency p95, and sanitized error buffer (platform operators only)',
  })
  getMonitoringSnapshot() {
    return this.errorMonitoring.getSnapshot();
  }

  @ApiBearerAuth()
  @SkipTenantScope()
  @PlatformOperator()
  @Post('jobs/ping')
  @ApiOperation({ summary: 'Enqueue a diagnostic heartbeat job into BullMQ (platform operators only)' })
  enqueuePing(@Body() dto: EnqueuePingDto) {
    return this.queueService.enqueuePing(dto);
  }
}
