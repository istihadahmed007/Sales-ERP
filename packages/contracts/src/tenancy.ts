import { z } from 'zod';
import {
  CountryCodeSchema,
  CurrencyCodeSchema,
  SlugSchema,
  TimezoneSchema,
  UuidSchema,
} from './common';

export const TenantStatusValues = ['TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const;
export const TenantStatusSchema = z.enum(TenantStatusValues);
export type TenantStatus = z.infer<typeof TenantStatusSchema>;

export const SubscriptionPlanValues = ['STARTER', 'GROWTH', 'ENTERPRISE'] as const;
export const SubscriptionPlanSchema = z.enum(SubscriptionPlanValues);
export type SubscriptionPlan = z.infer<typeof SubscriptionPlanSchema>;

export const CompanyStatusValues = ['ACTIVE', 'INACTIVE', 'ARCHIVED'] as const;
export const CompanyStatusSchema = z.enum(CompanyStatusValues);
export type CompanyStatus = z.infer<typeof CompanyStatusSchema>;

export const BranchTypeValues = [
  'HEADQUARTERS',
  'RETAIL_STORE',
  'TRAVEL_DESK',
  'WAREHOUSE',
  'BACK_OFFICE',
  'VIRTUAL',
] as const;
export const BranchTypeSchema = z.enum(BranchTypeValues);
export type BranchType = z.infer<typeof BranchTypeSchema>;

export const BranchStatusValues = ['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'CLOSED'] as const;
export const BranchStatusSchema = z.enum(BranchStatusValues);
export type BranchStatus = z.infer<typeof BranchStatusSchema>;

export const ModuleCategoryValues = [
  'PLATFORM',
  'COMMERCE',
  'OPERATIONS',
  'FINANCE',
  'GROWTH',
  'INTELLIGENCE',
] as const;
export const ModuleCategorySchema = z.enum(ModuleCategoryValues);
export type ModuleCategory = z.infer<typeof ModuleCategorySchema>;

export const ModuleInstallStatusValues = ['ENABLED', 'DISABLED', 'TRIAL', 'SUSPENDED'] as const;
export const ModuleInstallStatusSchema = z.enum(ModuleInstallStatusValues);
export type ModuleInstallStatus = z.infer<typeof ModuleInstallStatusSchema>;

export const CreateTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: SlugSchema,
  plan: SubscriptionPlanSchema.default('STARTER'),
  status: TenantStatusSchema.default('TRIAL'),
  defaultLocale: z.string().trim().min(2).max(16).default('en-US'),
  defaultTimezone: TimezoneSchema,
  defaultCurrency: CurrencyCodeSchema.default('USD'),
  metadata: z.record(z.unknown()).optional(),
});
export type CreateTenantInput = z.infer<typeof CreateTenantSchema>;

export const UpdateTenantSchema = CreateTenantSchema.partial();
export type UpdateTenantInput = z.infer<typeof UpdateTenantSchema>;

export const CreateCompanySchema = z.object({
  tenantId: UuidSchema,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/, 'Company code must be alphanumeric with _ or -'),
  legalName: z.string().trim().min(2).max(180),
  displayName: z.string().trim().min(2).max(120),
  taxId: z.string().trim().max(64).optional(),
  registrationNo: z.string().trim().max(64).optional(),
  countryCode: CountryCodeSchema.default('US'),
  baseCurrency: CurrencyCodeSchema.default('USD'),
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12).default(1),
  timezone: TimezoneSchema,
  status: CompanyStatusSchema.default('ACTIVE'),
  settings: z.record(z.unknown()).optional(),
});
export type CreateCompanyInput = z.infer<typeof CreateCompanySchema>;

export const UpdateCompanySchema = CreateCompanySchema.omit({ tenantId: true }).partial();
export type UpdateCompanyInput = z.infer<typeof UpdateCompanySchema>;

export const CreateBranchSchema = z.object({
  tenantId: UuidSchema,
  companyId: UuidSchema,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/, 'Branch code must be alphanumeric with _ or -'),
  name: z.string().trim().min(2).max(120),
  type: BranchTypeSchema.default('RETAIL_STORE'),
  status: BranchStatusSchema.default('ACTIVE'),
  isHeadquarters: z.boolean().default(false),
  timezone: TimezoneSchema,
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email().max(120).optional(),
  addressLine1: z.string().trim().max(180).optional(),
  addressLine2: z.string().trim().max(180).optional(),
  city: z.string().trim().max(80).optional(),
  stateProvince: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(24).optional(),
  countryCode: CountryCodeSchema.default('US'),
  settings: z.record(z.unknown()).optional(),
});
export type CreateBranchInput = z.infer<typeof CreateBranchSchema>;

export const UpdateBranchSchema = CreateBranchSchema.omit({
  tenantId: true,
  companyId: true,
}).partial();
export type UpdateBranchInput = z.infer<typeof UpdateBranchSchema>;

export const UpsertTenantModuleSchema = z.object({
  moduleKey: z.string().trim().toUpperCase().min(2).max(64),
  status: ModuleInstallStatusSchema.default('ENABLED'),
  config: z.record(z.unknown()).optional(),
});
export type UpsertTenantModuleInput = z.infer<typeof UpsertTenantModuleSchema>;

export const UpsertCompanyModuleSchema = z.object({
  moduleKey: z.string().trim().toUpperCase().min(2).max(64),
  isEnabled: z.boolean(),
  configOverride: z.record(z.unknown()).optional(),
});
export type UpsertCompanyModuleInput = z.infer<typeof UpsertCompanyModuleSchema>;
