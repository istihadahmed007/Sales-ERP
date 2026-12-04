import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AiProviderKind } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AiScopeQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  status?: string;
}

export class AskAiCopilotDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ example: 'How much did we sell this month?' })
  @IsString()
  @MaxLength(2000)
  question!: string;

  @ApiPropertyOptional({ enum: AiProviderKind })
  @IsOptional()
  @IsEnum(AiProviderKind)
  provider?: AiProviderKind;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  promptKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  promptVersion?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  autoProposeActions?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;
}

export class RunAiToolDto {
  @ApiProperty()
  @IsString()
  @MaxLength(80)
  toolKey!: string;

  @ApiProperty({ type: Object })
  @IsObject()
  input!: Record<string, unknown>;
}

export class CreateAiPromptTemplateDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiProperty({ example: 'copilot.general' })
  @IsString()
  @MaxLength(64)
  key!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(4000)
  systemPrompt!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(4000)
  userPromptTemplate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  modelName?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  temperature?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  activateNow?: boolean;
}

export class UpsertAiUsagePolicyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @ApiPropertyOptional({ enum: AiProviderKind, default: AiProviderKind.LOCAL_DETERMINISTIC })
  @IsOptional()
  @IsEnum(AiProviderKind)
  preferredProvider?: AiProviderKind;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowExternalProvider?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  redactSensitiveFields?: boolean;

  @ApiPropertyOptional({ default: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  dailyRequestLimit?: number;

  @ApiPropertyOptional({ default: 250000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  dailyTokenLimit?: number;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  monthlyCostLimitUsd?: number;
}

export type AiProposalActionType =
  | 'CREATE_PURCHASE_REQUEST'
  | 'CREATE_CRM_FOLLOWUP_TASK'
  | 'ASSIGN_CRM_LEAD_OWNER'
  | 'SEND_OVERDUE_REMINDER_NOTIFICATION'
  | 'UPDATE_TRAVEL_VISA_STATUS';

export class CreateAiProposalDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  interactionId?: string;

  @ApiProperty({
    enum: [
      'CREATE_PURCHASE_REQUEST',
      'CREATE_CRM_FOLLOWUP_TASK',
      'ASSIGN_CRM_LEAD_OWNER',
      'SEND_OVERDUE_REMINDER_NOTIFICATION',
      'UPDATE_TRAVEL_VISA_STATUS',
    ],
  })
  @IsString()
  actionType!: AiProposalActionType;

  @ApiProperty()
  @IsString()
  @MaxLength(180)
  title!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(1000)
  rationale!: string;

  @ApiProperty({ type: Object })
  @IsObject()
  payload!: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sourceToolKey?: string;
}

export class DecideAiProposalDto {
  @ApiProperty({ enum: ['APPROVE', 'REJECT'] })
  @IsString()
  decision!: 'APPROVE' | 'REJECT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  executeImmediately?: boolean;
}
