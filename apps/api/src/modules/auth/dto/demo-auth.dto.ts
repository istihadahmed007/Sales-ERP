import { DeviceType } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export enum DemoAccountType {
  WORKSPACE_ADMIN = 'WORKSPACE_ADMIN',
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
}

export class DemoLoginDto {
  @ApiProperty({
    enum: DemoAccountType,
    example: DemoAccountType.WORKSPACE_ADMIN,
    description: 'Selects either the isolated Demo Workspace Admin or Demo Platform Super Admin account',
  })
  @IsEnum(DemoAccountType)
  accountType!: DemoAccountType;

  @ApiPropertyOptional({
    description: 'Optional flag to reset the isolated demo sandbox before logging in',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  resetBeforeLogin?: boolean;

  @ApiPropertyOptional({ example: 'Demo Browser Preview' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceName?: string;

  @ApiPropertyOptional({ enum: DeviceType, default: DeviceType.WEB })
  @IsOptional()
  @IsEnum(DeviceType)
  deviceType?: DeviceType;
}
