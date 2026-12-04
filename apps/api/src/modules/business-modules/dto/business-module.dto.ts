import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ModuleInstallStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpsertTenantModuleDto {
  @ApiProperty({ example: 'RETAIL_POS' })
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Z0-9_]+$/, {
    message: 'moduleKey must be uppercase alphanumeric with underscores',
  })
  moduleKey!: string;

  @ApiPropertyOptional({ enum: ModuleInstallStatus, default: ModuleInstallStatus.ENABLED })
  @IsOptional()
  @IsEnum(ModuleInstallStatus)
  status?: ModuleInstallStatus;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class UpsertCompanyModuleDto {
  @ApiProperty({ example: 'RETAIL_POS' })
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Z0-9_]+$/, {
    message: 'moduleKey must be uppercase alphanumeric with underscores',
  })
  moduleKey!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  isEnabled!: boolean;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  configOverride?: Record<string, unknown>;
}
