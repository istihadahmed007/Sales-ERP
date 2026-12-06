import { z } from 'zod';
import { SlugSchema, UuidSchema } from './common';

export const PasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one digit')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const DeviceTypeValues = ['WEB', 'ANDROID', 'API', 'UNKNOWN'] as const;
export const DeviceTypeSchema = z.enum(DeviceTypeValues);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: PasswordSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(32).optional(),
  locale: z.string().trim().min(2).max(16).default('en-US'),
  timezone: z.string().trim().min(2).max(64).default('UTC'),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().max(120).optional(),
  deviceType: DeviceTypeSchema.default('WEB'),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const EmergencyAccessSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  emergencyCode: z.string().min(1, 'Emergency access code is required').max(256),
  deviceName: z.string().trim().min(1, 'Device name is required').max(120),
  deviceType: DeviceTypeSchema.default('WEB'),
});
export type EmergencyAccessInput = z.infer<typeof EmergencyAccessSchema>;

export const PlatformAdminBootstrapSchema = z.object({
  bootstrapSecret: z.string().min(16, 'Bootstrap secret is required').max(256),
  reason: z.string().trim().max(240).optional(),
});
export type PlatformAdminBootstrapInput = z.infer<typeof PlatformAdminBootstrapSchema>;

export const VerifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const ResendVerificationSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
});

export const ResetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: PasswordSchema,
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(16).max(2048).optional(),
});

export const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  avatarUrl: z.string().trim().url().max(512).nullable().optional(),
  locale: z.string().trim().min(2).max(16).optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: PasswordSchema,
  revokeOtherSessions: z.boolean().default(true),
});

export const ScopeTypeValues = ['TENANT', 'COMPANY', 'BRANCH'] as const;
export const ScopeTypeSchema = z.enum(ScopeTypeValues);
export type ScopeType = z.infer<typeof ScopeTypeSchema>;

export const CreateRoleSchema = z.object({
  key: SlugSchema.transform((v) => v.toUpperCase().replace(/-/g, '_')),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  rank: z.coerce.number().int().min(1).max(99).default(20),
  permissionKeys: z.array(z.string().trim().min(3).max(80)).min(1),
});

export const CreateInvitationSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  roleId: UuidSchema,
  scopeType: ScopeTypeSchema.default('TENANT'),
  companyId: UuidSchema.optional(),
  branchId: UuidSchema.optional(),
});

export const AcceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const AssignRoleSchema = z.object({
  roleId: UuidSchema,
  scopeType: ScopeTypeSchema.default('TENANT'),
  companyId: UuidSchema.optional(),
  branchId: UuidSchema.optional(),
  expiresAt: z.string().datetime().optional(),
});
