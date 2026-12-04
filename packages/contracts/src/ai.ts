import { z } from 'zod';

export const AiProviderKindValues = [
  'LOCAL_DETERMINISTIC',
  'OPENAI_COMPATIBLE',
  'GEMINI_REST',
  'ANTHROPIC_COMPATIBLE',
] as const;

export const AiPromptStatusValues = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;

export const AiProposalStatusValues = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXECUTED',
  'FAILED',
  'CANCELLED',
] as const;

export const AiProposalActionTypeValues = [
  'CREATE_PURCHASE_REQUEST',
  'CREATE_CRM_FOLLOWUP_TASK',
  'ASSIGN_CRM_LEAD_OWNER',
  'SEND_OVERDUE_REMINDER_NOTIFICATION',
  'UPDATE_TRAVEL_VISA_STATUS',
] as const;

export const AiToolExecutionStatusValues = [
  'SUCCESS',
  'DENIED',
  'VALIDATION_FAILED',
  'ERROR',
] as const;

export const AiCopilotAskSchema = z.object({
  companyId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  question: z.string().trim().min(2).max(2000),
  provider: z.enum(AiProviderKindValues).optional(),
  promptKey: z.string().trim().max(64).optional(),
  promptVersion: z.number().int().min(1).optional(),
  autoProposeActions: z.boolean().optional(),
  idempotencyKey: z.string().trim().max(160).optional(),
});

export const AiProposeActionSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  actionType: z.enum(AiProposalActionTypeValues),
  title: z.string().trim().min(3).max(180),
  rationale: z.string().trim().min(3).max(1000),
  payload: z.record(z.string(), z.unknown()),
  sourceToolKey: z.string().trim().max(80).optional(),
});
