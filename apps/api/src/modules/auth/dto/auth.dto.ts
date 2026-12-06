import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DeviceType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const PASSWORD_COMPLEXITY_MSG =
  'Password must be 10-128 characters and include uppercase, lowercase, digit, and special character';

export class RegisterDto {
  @ApiProperty({ example: 'amina.rahman@acme.example' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'StrongPass#2026' })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  @Matches(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/, {
    message: PASSWORD_COMPLEXITY_MSG,
  })
  password!: string;

  @ApiProperty({ example: 'Amina' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName!: string;

  @ApiProperty({ example: 'Rahman' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName!: string;

  @ApiPropertyOptional({ example: '+1-212-555-0190' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional({ example: 'en-US', default: 'en-US' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(16)
  locale?: string;

  @ApiPropertyOptional({ example: 'UTC', default: 'UTC' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  timezone?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'amina.rahman@acme.example' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'StrongPass#2026' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ example: 'Chrome on Windows 11' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceName?: string;

  @ApiPropertyOptional({ enum: DeviceType, default: DeviceType.WEB })
  @IsOptional()
  @IsEnum(DeviceType)
  deviceType?: DeviceType;
}

export class EmergencyAccessDto {
  @ApiProperty({ example: 'amina.rahman@acme.example' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ description: 'Server-configured emergency access code' })
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  emergencyCode!: string;

  @ApiProperty({ example: 'Emergency Recovery Workstation' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deviceName!: string;

  @ApiPropertyOptional({ enum: DeviceType, default: DeviceType.WEB })
  @IsOptional()
  @IsEnum(DeviceType)
  deviceType?: DeviceType;
}

export class VerifyEmailDto {
  @ApiProperty()
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  token!: string;
}

export class EmailOnlyDto {
  @ApiProperty({ example: 'amina.rahman@acme.example' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  token!: string;

  @ApiProperty({ example: 'NewStrongPass#2026' })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  @Matches(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/, {
    message: PASSWORD_COMPLEXITY_MSG,
  })
  newPassword!: string;
}

export class RefreshTokenDto {
  @ApiPropertyOptional({ description: 'Optional when sent via HttpOnly refresh cookie' })
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(2048)
  refreshToken?: string;
}

export class GoogleIdTokenDto {
  @ApiProperty({ description: 'Google OIDC ID token from Google Sign-In / Credential Manager' })
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;

  @ApiPropertyOptional({ example: 'Pixel 9 Pro' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceName?: string;

  @ApiPropertyOptional({ enum: DeviceType, default: DeviceType.ANDROID })
  @IsOptional()
  @IsEnum(DeviceType)
  deviceType?: DeviceType;
}

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Amina' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Rahman' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName?: string;

  @ApiPropertyOptional({ example: 'Amina Rahman' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  displayName?: string;

  @ApiPropertyOptional({ example: '+1-212-555-0190', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/avatar.png', nullable: true })
  @IsOptional()
  @IsUrl()
  @MaxLength(512)
  avatarUrl?: string | null;

  @ApiPropertyOptional({ example: 'en-US' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(16)
  locale?: string;

  @ApiPropertyOptional({ example: 'Asia/Dhaka' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  timezone?: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  @Matches(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/, {
    message: PASSWORD_COMPLEXITY_MSG,
  })
  newPassword!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  revokeOtherSessions?: boolean;
}

export class RegisterPushTokenDto {
  @ApiProperty({ example: 'fcm-device-registration-token-sample' })
  @IsString()
  @MinLength(10)
  @MaxLength(512)
  pushToken!: string;

  @ApiPropertyOptional({ example: 'FCM', default: 'FCM' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  provider?: string;

  @ApiPropertyOptional({ example: 'Pixel 9 Pro (Android 15)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceName?: string;
}

export class PlatformAdminBootstrapDto {
  @ApiProperty({ description: 'Server-configured one-time bootstrap secret (PLATFORM_ADMIN_BOOTSTRAP_SECRET)' })
  @IsString()
  @MinLength(16)
  @MaxLength(256)
  bootstrapSecret!: string;

  @ApiPropertyOptional({ example: 'Initial production Platform Super Admin setup' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(240)
  reason?: string;
}
