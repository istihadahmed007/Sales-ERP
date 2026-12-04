import { z } from 'zod';

export const WORKFLOW_NODE_TYPES = [
  'TRIGGER',
  'CONDITION',
  'DELAY',
  'APPROVAL',
  'ACTION',
] as const;

export const WORKFLOW_ACTION_TYPES = [
  'SEND_NOTIFICATION',
  'SEND_EMAIL',
  'SEND_WHATSAPP_TEMPLATE',
  'CALL_WEBHOOK',
  'CREATE_CRM_TASK',
  'ASSIGN_LEAD_OWNER',
  'UPDATE_RECORD_STATUS',
  'EMIT_DOMAIN_EVENT',
] as const;

export const WORKFLOW_EDGE_BRANCHES = [
  'NEXT',
  'TRUE',
  'FALSE',
  'APPROVED',
  'REJECTED',
  'ON_FAILURE',
] as const;

export const WORKFLOW_CONDITION_OPERATORS = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'not_contains',
  'in',
  'exists',
  'is_empty',
  'regex',
] as const;

export const ConditionLeafSchema = z.object({
  field: z.string().trim().min(1).max(160),
  operator: z.enum(WORKFLOW_CONDITION_OPERATORS),
  value: z.unknown().optional(),
});

export interface ConditionGroupInput {
  match: 'ALL' | 'ANY';
  rules: Array<z.infer<typeof ConditionLeafSchema> | ConditionGroupInput>;
}

export const ConditionGroupSchema: z.ZodType<ConditionGroupInput> = z.lazy(() =>
  z.object({
    match: z.enum(['ALL', 'ANY']),
    rules: z.array(z.union([ConditionLeafSchema, ConditionGroupSchema])),
  }),
);

export const WorkflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum(WORKFLOW_NODE_TYPES),
  label: z.string().trim().min(1).max(140),
  position: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .default({ x: 80, y: 80 }),
  actionType: z.enum(WORKFLOW_ACTION_TYPES).optional(),
  isSensitive: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  requiredPermission: z.string().trim().max(80).optional(),
  maxRetries: z.number().int().min(0).max(10).optional(),
  backoffSeconds: z.number().int().min(1).max(86400).optional(),
  config: z.record(z.string(), z.unknown()).default({}),
});

export const WorkflowEdgeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  sourceNodeId: z.string().trim().min(1).max(80),
  targetNodeId: z.string().trim().min(1).max(80),
  branch: z.enum(WORKFLOW_EDGE_BRANCHES).default('NEXT'),
});

export const WorkflowGraphSchema = z.object({
  nodes: z.array(WorkflowNodeSchema).min(1),
  edges: z.array(WorkflowEdgeSchema).default([]),
});

export const CreateWorkflowDefinitionSchema = z.object({
  companyId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  key: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(500).optional(),
  triggerType: z.enum(['EVENT', 'SCHEDULED', 'MANUAL']),
  eventName: z.string().trim().max(120).optional(),
  scheduleCron: z.string().trim().max(100).optional(),
  scheduleIntervalMinutes: z.number().int().min(1).max(43200).optional(),
  timezone: z.string().trim().max(64).default('UTC'),
  testModeEnabled: z.boolean().default(false),
  activateNow: z.boolean().default(false),
  defaultMaxRetries: z.number().int().min(0).max(10).default(3),
  defaultBackoffSeconds: z.number().int().min(1).max(86400).default(30),
  graphDefinition: WorkflowGraphSchema,
});

export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;
export type WorkflowEdge = z.infer<typeof WorkflowEdgeSchema>;
export type WorkflowGraph = z.infer<typeof WorkflowGraphSchema>;
