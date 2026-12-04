import { z } from 'zod';
import { CountryCodeSchema, CurrencyCodeSchema, UuidSchema } from './common';

export const CrmPartyTypeValues = ['CUSTOMER', 'SUPPLIER', 'BOTH'] as const;
export const CrmPartyTypeSchema = z.enum(CrmPartyTypeValues);

export const CrmPartyKindValues = ['INDIVIDUAL', 'ORGANIZATION'] as const;
export const CrmPartyKindSchema = z.enum(CrmPartyKindValues);

export const CrmPartyStatusValues = ['ACTIVE', 'INACTIVE', 'BLOCKED'] as const;
export const CrmPartyStatusSchema = z.enum(CrmPartyStatusValues);

export const CrmLeadStatusValues = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'] as const;
export const CrmLeadStatusSchema = z.enum(CrmLeadStatusValues);

export const CrmStageTypeValues = ['OPEN', 'QUALIFIED', 'WON', 'LOST'] as const;
export const CrmStageTypeSchema = z.enum(CrmStageTypeValues);

export const CrmActivityTypeValues = [
  'NOTE',
  'CALL',
  'MEETING',
  'FOLLOW_UP',
  'EMAIL',
  'STAGE_CHANGE',
  'ASSIGNMENT',
  'CONVERSION',
  'TASK',
] as const;
export const CrmActivityTypeSchema = z.enum(CrmActivityTypeValues);

export const CrmCallOutcomeValues = [
  'CONNECTED',
  'NO_ANSWER',
  'VOICEMAIL',
  'BUSY',
  'CALLBACK_REQUESTED',
] as const;
export const CrmCallOutcomeSchema = z.enum(CrmCallOutcomeValues);

export const CrmTaskTypeValues = ['FOLLOW_UP', 'CALL', 'MEETING', 'TODO'] as const;
export const CrmTaskTypeSchema = z.enum(CrmTaskTypeValues);

export const CrmTaskPriorityValues = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const CrmTaskPrioritySchema = z.enum(CrmTaskPriorityValues);

export const CrmTaskStatusValues = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const CrmTaskStatusSchema = z.enum(CrmTaskStatusValues);

export const DuplicateHandlingValues = ['REJECT', 'FLAG', 'SKIP'] as const;
export const DuplicateHandlingSchema = z.enum(DuplicateHandlingValues);

export const CreateCrmPartySchema = z.object({
  companyId: UuidSchema,
  branchId: UuidSchema.optional(),
  code: z.string().trim().toUpperCase().min(2).max(32).optional(),
  partyType: CrmPartyTypeSchema.default('CUSTOMER'),
  kind: CrmPartyKindSchema.default('ORGANIZATION'),
  name: z.string().trim().min(2).max(160),
  legalName: z.string().trim().max(180).optional(),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().max(32).optional(),
  taxId: z.string().trim().max(64).optional(),
  website: z.string().trim().url().max(255).optional(),
  industry: z.string().trim().max(80).optional(),
  currency: CurrencyCodeSchema.default('USD'),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(0),
  ownerUserId: UuidSchema.optional(),
  status: CrmPartyStatusSchema.default('ACTIVE'),
  addressLine1: z.string().trim().max(180).optional(),
  city: z.string().trim().max(80).optional(),
  stateProvince: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(24).optional(),
  countryCode: CountryCodeSchema.default('US'),
  tags: z.array(z.string().trim().min(1).max(40)).max(25).default([]),
  segmentIds: z.array(UuidSchema).default([]),
});

export const CreateCrmLeadSchema = z.object({
  companyId: UuidSchema,
  branchId: UuidSchema.optional(),
  title: z.string().trim().min(2).max(160),
  fullName: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(160).optional(),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().max(32).optional(),
  sourceId: UuidSchema.optional(),
  pipelineId: UuidSchema.optional(),
  stageId: UuidSchema.optional(),
  ownerUserId: UuidSchema.optional(),
  qualificationScore: z.coerce.number().int().min(0).max(100).default(0),
  expectedValue: z.coerce.number().min(0).default(0),
  currency: CurrencyCodeSchema.default('USD'),
  expectedCloseDate: z.string().datetime().optional(),
  nextFollowUpAt: z.string().datetime().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(25).default([]),
  duplicateHandling: DuplicateHandlingSchema.default('REJECT'),
});

export const ConvertCrmLeadSchema = z.object({
  partyType: CrmPartyTypeSchema.default('CUSTOMER'),
  existingPartyId: UuidSchema.optional(),
  partyName: z.string().trim().min(2).max(160).optional(),
  createInitialTask: z.boolean().default(false),
});

export const CreateCrmTaskSchema = z.object({
  companyId: UuidSchema,
  branchId: UuidSchema.optional(),
  leadId: UuidSchema.optional(),
  partyId: UuidSchema.optional(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  taskType: CrmTaskTypeSchema.default('FOLLOW_UP'),
  priority: CrmTaskPrioritySchema.default('MEDIUM'),
  dueAt: z.string().datetime(),
  assignedToUserId: UuidSchema.optional(),
});
