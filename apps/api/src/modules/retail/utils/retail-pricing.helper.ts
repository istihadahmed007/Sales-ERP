import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CrmPartyStatus,
  CrmPartyType,
  LoyaltyTransactionType,
  PaymentMethod,
  Prisma,
  RetailPaymentMethod,
  RetailPromotionType,
} from '@prisma/client';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RetailCheckoutLineDto } from '../dto/retail.dto';

export function mapRetailPaymentMethod(method: RetailPaymentMethod): PaymentMethod {
  switch (method) {
    case RetailPaymentMethod.CASH:
      return PaymentMethod.CASH;
    case RetailPaymentMethod.CARD:
      return PaymentMethod.CARD;
    case RetailPaymentMethod.MOBILE_WALLET:
      return PaymentMethod.MOBILE_MONEY;
    case RetailPaymentMethod.BANK_TRANSFER:
      return PaymentMethod.BANK_TRANSFER;
  }
}

export function computeLoyaltyTier(lifetimeEarned: number): string {
  if (lifetimeEarned >= 5000) return 'PLATINUM';
  if (lifetimeEarned >= 2000) return 'GOLD';
  if (lifetimeEarned >= 500) return 'SILVER';
  return 'BRONZE';
}

export async function ensureWalkInCustomerInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  companyId: string,
  branchId: string,
) {
  const existing = await tx.crmParty.findUnique({
    where: { companyId_code: { companyId, code: 'WALKIN-POS' } },
  });
  if (existing && !existing.deletedAt) {
    return existing;
  }

  return tx.crmParty.create({
    data: {
      tenantId,
      companyId,
      branchId,
      code: 'WALKIN-POS',
      name: 'Walk-in Retail Customer',
      partyType: CrmPartyType.CUSTOMER,
      status: CrmPartyStatus.ACTIVE,
      currency: 'USD',
      paymentTermsDays: 0,
    },
  });
}

export interface PricedRetailLine {
  lineNumber: number;
  productId: string;
  variantId: string | null;
  skuSnapshot: string;
  barcodeSnapshot: string | null;
  nameSnapshot: string;
  trackInventory: boolean;
  isService: boolean;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  taxRateId: string | null;
  taxRatePercent: number;
  taxAmount: number;
  lineSubtotal: number;
  lineTotal: number;
}

export async function priceAndValidateRetailLinesInTx(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    companyId: string;
    warehouseId: string;
    promotionCode?: string;
    customerId?: string | null;
    redeemLoyaltyPoints?: number;
    lines: RetailCheckoutLineDto[];
  },
) {
  const pricedLines: PricedRetailLine[] = [];
  let subtotalAmount = 0;

  for (let i = 0; i < params.lines.length; i++) {
    const reqLine = params.lines[i]!;
    const product = await tx.product.findFirst({
      where: {
        id: reqLine.productId,
        companyId: params.companyId,
        tenantId: params.tenantId,
        deletedAt: null,
        isActive: true,
      },
      include: { taxRate: true },
    });
    if (!product) {
      throw new NotFoundException(`Product ${reqLine.productId} not found in company`);
    }

    const variant = reqLine.variantId
      ? await tx.productVariant.findFirst({
          where: {
            id: reqLine.variantId,
            productId: product.id,
            companyId: params.companyId,
            deletedAt: null,
            isActive: true,
          },
        })
      : null;
    if (reqLine.variantId && !variant) {
      throw new NotFoundException(`Product variant ${reqLine.variantId} not found`);
    }

    const quantity = Number(reqLine.quantity);
    const unitPrice =
      reqLine.unitPrice !== undefined
        ? Number(reqLine.unitPrice)
        : Number(variant?.sellingPrice ?? product.sellingPrice);
    const unitCost = Number(variant?.costPrice ?? product.costPrice ?? 0);
    const lineSubtotal = roundMoney(quantity * unitPrice);
    const taxRatePercent = product.taxRate?.isActive ? Number(product.taxRate.ratePercent) : 0;
    const taxAmount = product.taxRate?.isInclusive
      ? roundMoney(lineSubtotal - lineSubtotal / (1 + taxRatePercent / 100))
      : roundMoney((lineSubtotal * taxRatePercent) / 100);
    const netSubtotal = product.taxRate?.isInclusive
      ? roundMoney(lineSubtotal - taxAmount)
      : lineSubtotal;

    subtotalAmount = roundMoney(subtotalAmount + netSubtotal);
    pricedLines.push({
      lineNumber: i + 1,
      productId: product.id,
      variantId: variant?.id ?? null,
      skuSnapshot: variant?.sku ?? product.sku,
      barcodeSnapshot: variant?.barcode ?? product.barcode ?? null,
      nameSnapshot: variant ? `${product.name} (${variant.name})` : product.name,
      trackInventory: product.trackInventory,
      isService: product.itemType === 'SERVICE',
      quantity,
      unitPrice,
      unitCost,
      taxRateId: product.taxRateId ?? null,
      taxRatePercent,
      taxAmount,
      lineSubtotal: netSubtotal,
      lineTotal: roundMoney(netSubtotal + taxAmount),
    });
  }

  let promotion: Awaited<ReturnType<typeof tx.retailPromotion.findFirst>> = null;
  let discountAmount = 0;
  if (params.promotionCode?.trim()) {
    const code = params.promotionCode.trim().toUpperCase();
    promotion = await tx.retailPromotion.findFirst({
      where: {
        companyId: params.companyId,
        code,
        isActive: true,
      },
    });
    if (!promotion) {
      throw new BadRequestException(`Promotion code '${code}' is invalid or inactive`);
    }
    const now = new Date();
    if (promotion.startsAt && now < new Date(promotion.startsAt)) {
      throw new BadRequestException(`Promotion '${code}' has not started yet`);
    }
    if (promotion.endsAt && now > new Date(promotion.endsAt)) {
      throw new BadRequestException(`Promotion '${code}' has expired`);
    }
    if (subtotalAmount < Number(promotion.minOrderAmount)) {
      throw new BadRequestException(
        `Promotion '${code}' requires minimum subtotal of ${Number(promotion.minOrderAmount)}`,
      );
    }
    const rawDiscount =
      promotion.promotionType === RetailPromotionType.PERCENTAGE
        ? roundMoney((subtotalAmount * Number(promotion.discountValue)) / 100)
        : Number(promotion.discountValue);
    discountAmount = promotion.maxDiscountAmount
      ? Math.min(rawDiscount, Number(promotion.maxDiscountAmount))
      : rawDiscount;
    discountAmount = Math.min(subtotalAmount, roundMoney(discountAmount));
  }

  const loyaltyProgram = await tx.loyaltyProgram.findUnique({
    where: { companyId: params.companyId },
  });
  const loyaltyAccount = params.customerId
    ? await tx.loyaltyAccount.findUnique({
        where: {
          companyId_customerId: {
            companyId: params.companyId,
            customerId: params.customerId,
          },
        },
      })
    : null;

  let loyaltyDiscountAmount = 0;
  const redeemPoints = params.redeemLoyaltyPoints ?? 0;
  if (redeemPoints > 0) {
    if (!params.customerId) {
      throw new BadRequestException('Customer is required to redeem loyalty points');
    }
    if (!loyaltyProgram || !loyaltyProgram.isActive) {
      throw new BadRequestException('Loyalty program is not active for this company');
    }
    if (!loyaltyAccount || loyaltyAccount.pointsBalance < redeemPoints) {
      throw new BadRequestException('Insufficient loyalty points balance for redemption');
    }
    if (redeemPoints < loyaltyProgram.minRedeemPoints) {
      throw new BadRequestException(
        `Minimum redeemable loyalty points is ${loyaltyProgram.minRedeemPoints}`,
      );
    }
    const rawValue = roundMoney(redeemPoints * Number(loyaltyProgram.currencyPerPoint));
    const maxAllowed = Math.max(0, roundMoney(subtotalAmount - discountAmount));
    loyaltyDiscountAmount = Math.min(rawValue, maxAllowed);
  }

  const totalDiscounts = roundMoney(discountAmount + loyaltyDiscountAmount);
  const discountRatio = subtotalAmount > 0 ? totalDiscounts / subtotalAmount : 0;
  let adjustedTaxTotal = 0;
  for (const line of pricedLines) {
    const netAfterDisc = roundMoney(line.lineSubtotal * (1 - discountRatio));
    const adjTax = roundMoney((netAfterDisc * line.taxRatePercent) / 100);
    line.taxAmount = adjTax;
    line.lineTotal = roundMoney(netAfterDisc + adjTax);
    adjustedTaxTotal = roundMoney(adjustedTaxTotal + adjTax);
  }

  const netRevenue = Math.max(0, roundMoney(subtotalAmount - totalDiscounts));
  const totalAmount = roundMoney(netRevenue + adjustedTaxTotal);
  const pointsToEarn =
    loyaltyProgram && loyaltyProgram.isActive && params.customerId
      ? Math.floor(netRevenue * Number(loyaltyProgram.pointsPerCurrency))
      : 0;

  return {
    pricedLines,
    subtotalAmount,
    discountAmount,
    loyaltyDiscountAmount,
    taxAmount: adjustedTaxTotal,
    totalAmount,
    netRevenue,
    promotion,
    loyaltyProgram,
    loyaltyAccount,
    pointsToEarn,
    redeemPoints,
  };
}

export async function applyLoyaltyMutationInTx(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    companyId: string;
    customerId: string;
    actorUserId: string;
    earnPoints: number;
    redeemPoints: number;
    sourceType: string;
    sourceId: string;
  },
) {
  if (params.earnPoints === 0 && params.redeemPoints === 0) {
    return null;
  }

  let account = await tx.loyaltyAccount.findUnique({
    where: {
      companyId_customerId: {
        companyId: params.companyId,
        customerId: params.customerId,
      },
    },
  });

  if (!account) {
    account = await tx.loyaltyAccount.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        customerId: params.customerId,
        pointsBalance: 0,
        lifetimeEarned: 0,
        lifetimeRedeemed: 0,
        tier: 'BRONZE',
      },
    });
  }

  let balance = account.pointsBalance;
  let lifetimeEarned = account.lifetimeEarned;
  let lifetimeRedeemed = account.lifetimeRedeemed;

  if (params.redeemPoints > 0) {
    if (balance < params.redeemPoints) {
      throw new BadRequestException('Insufficient loyalty points balance');
    }
    balance -= params.redeemPoints;
    lifetimeRedeemed += params.redeemPoints;
    await tx.loyaltyTransaction.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        loyaltyAccountId: account.id,
        customerId: params.customerId,
        txType: LoyaltyTransactionType.REDEEM,
        points: -params.redeemPoints,
        balanceAfter: balance,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        notes: `Redeemed ${params.redeemPoints} points on ${params.sourceType}`,
        createdByUserId: params.actorUserId,
      },
    });
  }

  if (params.earnPoints > 0) {
    balance += params.earnPoints;
    lifetimeEarned += params.earnPoints;
    await tx.loyaltyTransaction.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        loyaltyAccountId: account.id,
        customerId: params.customerId,
        txType: LoyaltyTransactionType.EARN,
        points: params.earnPoints,
        balanceAfter: balance,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        notes: `Earned ${params.earnPoints} points from ${params.sourceType}`,
        createdByUserId: params.actorUserId,
      },
    });
  }

  return tx.loyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: balance,
      lifetimeEarned,
      lifetimeRedeemed,
      tier: computeLoyaltyTier(lifetimeEarned),
    },
  });
}

export async function dispatchDomainEvents(
  domainEventsService: DomainEventsService,
  events: Array<{
    id: string;
    tenantId: string;
    companyId: string;
    branchId?: string | null;
    eventName: string;
    aggregateType: string;
    aggregateId: string;
  }>,
) {
  for (const evt of events) {
    await domainEventsService.dispatchCommittedEvent(evt);
  }
}
