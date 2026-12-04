import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  NotificationChannel,
  WorkflowStatus,
  WorkflowTriggerType,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_EDGE_BRANCHES,
  WORKFLOW_NODE_TYPES,
} from '@salesflow/contracts';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class WorkflowScopeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({ enum: WorkflowStatus })
  @IsOptional()
  @IsEnum(WorkflowStatus)
  status?: WorkflowStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  eventName?: string;

  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsEnum(NotificationChannel)
  channel?: NotificationChannel;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  workflowId?: string;
}

export class CreateNotificationTemplateDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiProperty({ example: 'ORDER_CONFIRM_WA' })
  @IsString()
  @MaxLength(80)
  key!: string;

  @ApiProperty({ example: 'Order Confirmation WhatsApp Alert' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;

  @ApiProperty({ enum: NotificationChannel })
  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(240)
  subjectTemplate?: string;

  @ApiProperty()
  @IsString()
  bodyTemplate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  htmlTemplate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  variablesSchema?: Record<string, unknown>;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  submitForWhatsAppApproval?: boolean;

  @ApiPropertyOptional({ example: 'en_US' })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  whatsappLanguage?: string;

  @ApiPropertyOptional({ example: 'UTILITY' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  whatsappCategory?: string;
}

export class ApproveWhatsAppTemplateDto {
  @ApiProperty({ example: 'meta_tpl_order_confirmed_v1' })
  @IsString()
  @MaxLength(120)
  whatsappTemplateId!: string;

  @ApiPropertyOptional({ example: 'en_US' })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  whatsappLanguage?: string;

  @ApiPropertyOptional({ example: 'UTILITY' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  whatsappCategory?: string;
}

export class RejectWhatsAppTemplateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class CreateWebhookEndpointDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiProperty({ example: 'ERP_OMS_WEBHOOK' })
  @IsString()
  @MaxLength(80)
  key!: string;

  @ApiProperty({ example: 'External OMS Webhook' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiProperty({ example: 'https://hooks.partner.example/salesflow' })
  @IsUrl({ require_tld: false })
  @MaxLength(500)
  url!: string;

  @ApiPropertyOptional({ default: 'POST' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  httpMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  signingSecret?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;

  @ApiPropertyOptional({ default: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(30000)
  timeoutMs?: number;
}

export class WorkflowPositionDto {
  @Type(() => Number)
  @IsNumber()
  x!: number;

  @Type(() => Number)
  @IsNumber()
  y!: number;
}

export class WorkflowNodeDto {
  @IsString()
  @MaxLength(80)
  id!: string;

  @IsEnum(WORKFLOW_NODE_TYPES)
  type!: (typeof WORKFLOW_NODE_TYPES)[number];

  @IsString()
  @MaxLength(140)
  label!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkflowPositionDto)
  position?: WorkflowPositionDto;

  @IsOptional()
  @IsEnum(WORKFLOW_ACTION_TYPES)
  actionType?: (typeof WORKFLOW_ACTION_TYPES)[number];

  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean;

  @IsOptional()
  @IsBoolean()
  requireApproval?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  requiredPermission?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  maxRetries?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(86400)
  backoffSeconds?: number;

  @IsObject()
  config!: Record<string, unknown>;
}

export class WorkflowEdgeDto {
  @IsString()
  @MaxLength(80)
  id!: string;

  @IsString()
  @MaxLength(80)
  sourceNodeId!: string;

  @IsString()
  @MaxLength(80)
  targetNodeId!: string;

  @IsEnum(WORKFLOW_EDGE_BRANCHES)
  branch!: (typeof WORKFLOW_EDGE_BRANCHES)[number];
}

export class WorkflowGraphDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowNodeDto)
  nodes!: WorkflowNodeDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkflowEdgeDto)
  edges!: WorkflowEdgeDto[];
}

export class CreateWorkflowDefinitionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ example: 'WF-HIGH-VALUE-ORDER' })
  @IsString()
  @MaxLength(80)
  key!: string;

  @ApiProperty({ example: 'High-Value Order Dispatch & WhatsApp Notice' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: WorkflowTriggerType })
  @IsEnum(WorkflowTriggerType)
  triggerType!: WorkflowTriggerType;

  @ApiPropertyOptional({ example: 'order.confirmed' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  eventName?: string;

  @ApiPropertyOptional({ example: '*/15 * * * *' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  scheduleCron?: string;

  @ApiPropertyOptional({ example: 60 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(43200)
  scheduleIntervalMinutes?: number;

  @ApiPropertyOptional({ default: 'UTC' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  testModeEnabled?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  activateNow?: boolean;

  @ApiPropertyOptional({ default: 3 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  defaultMaxRetries?: number;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(86400)
  defaultBackoffSeconds?: number;

  @ApiProperty({ type: WorkflowGraphDto })
  @ValidateNested()
  @Type(() => WorkflowGraphDto)
  graphDefinition!: WorkflowGraphDto;
}

export class UpdateWorkflowDefinitionDto {
  @IsOptional()
  @IsString()
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(WorkflowTriggerType)
  triggerType?: WorkflowTriggerType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  eventName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  scheduleCron?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(43200)
  scheduleIntervalMinutes?: number;

  @IsOptional()
  @IsBoolean()
  testModeEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  defaultMaxRetries?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(86400)
  defaultBackoffSeconds?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkflowGraphDto)
  graphDefinition?: WorkflowGraphDto;
}

export class DispatchWorkflowEventDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ example: 'booking.confirmed' })
  @IsString()
  @MaxLength(120)
  eventName!: string;

  @ApiPropertyOptional({ example: 'BOOKING' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  aggregateType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  aggregateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;

  @ApiProperty({ example: { bookingNumber: 'BKG-2026-001', customerEmail: 'guest@example.com' } })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class TestWorkflowDto {
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  simulateOnly?: boolean;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiProperty({ example: { leadName: 'Acme Corp', amount: 15000 } })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class DecideWorkflowApprovalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}
