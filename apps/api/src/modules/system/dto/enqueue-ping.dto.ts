import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class EnqueuePingDto {
  @ApiProperty({ example: 'foundation-smoke-test', default: 'foundation-ping' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  message = 'foundation-ping';

  @ApiPropertyOptional({ example: 'admin-console' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  requestedBy?: string;
}
