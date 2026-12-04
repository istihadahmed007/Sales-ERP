import { z } from 'zod';

export const DependencyHealthStatusSchema = z.enum(['up', 'down']);

export const SystemInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  environment: z.enum(['development', 'test', 'production']),
  apiVersion: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
});

export type SystemInfo = z.infer<typeof SystemInfoSchema>;

export const EnqueueSystemPingSchema = z.object({
  message: z.string().trim().min(1).max(200).default('foundation-ping'),
  requestedBy: z.string().trim().max(80).optional(),
});

export type EnqueueSystemPingInput = z.infer<typeof EnqueueSystemPingSchema>;
