import { Injectable } from '@nestjs/common';
import { CrmStageType, Prisma } from '@prisma/client';

const DEFAULT_LEAD_SOURCES = [
  { key: 'WEBSITE_FORM', name: 'Website Inquiry', channel: 'INBOUND' },
  { key: 'WALK_IN', name: 'Branch Walk-In', channel: 'RETAIL' },
  { key: 'WHATSAPP', name: 'WhatsApp / Messaging', channel: 'MESSAGING' },
  { key: 'PHONE_INBOUND', name: 'Inbound Phone Call', channel: 'VOICE' },
  { key: 'REFERRAL', name: 'Customer Referral', channel: 'PARTNER' },
  { key: 'TRAVEL_OTA', name: 'Travel Portal / OTA', channel: 'TRAVEL' },
  { key: 'IMPORT', name: 'Bulk Import', channel: 'IMPORT' },
];

const DEFAULT_LOST_REASONS = [
  { key: 'PRICE_TOO_HIGH', name: 'Price / Margin Too High', description: 'Customer rejected quote due to pricing' },
  { key: 'COMPETITOR_WON', name: 'Lost to Competitor', description: 'Customer selected another vendor or agency' },
  { key: 'NO_BUDGET', name: 'No Approved Budget', description: 'Budget freeze or insufficient funds' },
  { key: 'TIMING_DEFERRED', name: 'Timeline Postponed', description: 'Project or trip postponed indefinitely' },
  { key: 'NO_RESPONSE', name: 'Unresponsive Prospect', description: 'No response after scheduled follow-ups' },
  { key: 'REQUIREMENT_MISMATCH', name: 'Product / Package Mismatch', description: 'Requested items or itinerary unavailable' },
];

const DEFAULT_PIPELINE_STAGES: Array<{
  key: string;
  name: string;
  stageType: CrmStageType;
  sortOrder: number;
  probability: number;
  color: string;
}> = [
  { key: 'NEW', name: 'New Lead', stageType: CrmStageType.OPEN, sortOrder: 1, probability: 10, color: '#64748b' },
  { key: 'CONTACTED', name: 'Contacted', stageType: CrmStageType.OPEN, sortOrder: 2, probability: 25, color: '#0284c7' },
  { key: 'QUALIFIED', name: 'Qualified', stageType: CrmStageType.QUALIFIED, sortOrder: 3, probability: 50, color: '#0f766e' },
  { key: 'PROPOSAL', name: 'Proposal Sent', stageType: CrmStageType.QUALIFIED, sortOrder: 4, probability: 75, color: '#4f46e5' },
  { key: 'NEGOTIATION', name: 'Negotiation', stageType: CrmStageType.QUALIFIED, sortOrder: 5, probability: 90, color: '#d97706' },
  { key: 'WON', name: 'Converted / Won', stageType: CrmStageType.WON, sortOrder: 6, probability: 100, color: '#16a34a' },
  { key: 'LOST', name: 'Closed Lost', stageType: CrmStageType.LOST, sortOrder: 7, probability: 0, color: '#dc2626' },
];

@Injectable()
export class CrmDefaultsService {
  async ensureTenantDefaults(tx: Prisma.TransactionClient, tenantId: string) {
    const existingPipeline = await tx.crmPipeline.findFirst({
      where: { tenantId, isDefault: true, isActive: true },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
    });

    if (existingPipeline && existingPipeline.stages.length > 0) {
      return { defaultPipeline: existingPipeline };
    }

    for (const src of DEFAULT_LEAD_SOURCES) {
      await tx.crmLeadSource.upsert({
        where: { tenantId_key: { tenantId, key: src.key } },
        update: {},
        create: {
          tenantId,
          key: src.key,
          name: src.name,
          channel: src.channel,
          isSystem: true,
          isActive: true,
        },
      });
    }

    for (const reason of DEFAULT_LOST_REASONS) {
      await tx.crmLostReason.upsert({
        where: { tenantId_key: { tenantId, key: reason.key } },
        update: {},
        create: {
          tenantId,
          key: reason.key,
          name: reason.name,
          description: reason.description,
          isSystem: true,
          isActive: true,
        },
      });
    }

    let pipeline = existingPipeline;
    if (!pipeline) {
      const created = await tx.crmPipeline.create({
        data: {
          tenantId,
          key: 'STANDARD_SALES',
          name: 'Standard Sales Pipeline',
          vertical: 'GENERAL',
          isDefault: true,
          isActive: true,
        },
      });

      for (const stage of DEFAULT_PIPELINE_STAGES) {
        await tx.crmPipelineStage.create({
          data: {
            tenantId,
            pipelineId: created.id,
            ...stage,
          },
        });
      }

      pipeline = await tx.crmPipeline.findUnique({
        where: { id: created.id },
        include: { stages: { orderBy: { sortOrder: 'asc' } } },
      });
    }

    return { defaultPipeline: pipeline! };
  }
}
