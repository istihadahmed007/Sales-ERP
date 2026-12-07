import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  DELIVERY_STATUSES,
  LEAD_STAGES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  QUOTE_STATUSES,
  TASK_PRIORITIES,
  type DeliveryStatus,
  type LeadStage,
  type OrderStatus,
  type PaymentMethod,
  type PaymentTerms,
  type QuoteStatus,
  type StockAdjustmentType,
  type TaskPriority,
} from '@salesflow/shared-types';

export class UpdateSettingsDto {
  @IsOptional() @IsString() companyName?: string;
  @IsOptional() @IsString() legalName?: string;
  @IsOptional() @IsString() taxId?: string;
  @IsOptional() @IsString() companyAddress?: string;
  @IsOptional() @IsString() companyPhone?: string;
  @IsOptional() @IsString() companyEmail?: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) defaultTaxRate?: number;
  @IsOptional() @IsString() defaultPaymentTerms?: string;
}

export class CreateLeadDto {
  @IsString() name!: string;
  @IsString() company!: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() source!: string;
  @IsOptional() @IsString() owner?: string;
  @IsNumber() @Min(0) estimatedValue!: number;
  @IsString() expectedCloseDate!: string;
  @IsIn(LEAD_STAGES) status!: LeadStage;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() nextFollowUp?: string;
  @IsOptional() @IsString() customerId?: string | null;
  @IsOptional() @IsString() contactId?: string | null;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class UpdateLeadDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() owner?: string;
  @IsOptional() @IsNumber() @Min(0) estimatedValue?: number;
  @IsOptional() @IsString() expectedCloseDate?: string;
  @IsOptional() @IsIn(LEAD_STAGES) status?: LeadStage;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() nextFollowUp?: string;
  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class CreateFollowUpDto {
  @IsString() title!: string;
  @IsString() dueDate!: string;
  @IsIn(TASK_PRIORITIES) priority!: TaskPriority;
  @IsOptional() @IsString() owner?: string;
}

export class CreateCustomerDto {
  @IsIn(['company', 'individual']) type!: 'company' | 'individual';
  @IsString() name!: string;
  @IsOptional() @IsString() companyName?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() billingAddress?: string;
  @IsOptional() @IsString() shippingAddress?: string;
  @IsIn(PAYMENT_TERMS) paymentTerms!: PaymentTerms;
  @IsOptional() @IsBoolean() taxExempt?: boolean;
  @IsOptional() @IsString() assignedRep?: string;
  @IsOptional() @IsIn(['Active', 'Inactive']) status?: 'Active' | 'Inactive';
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() contactId?: string | null;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class UpdateCustomerDto {
  @IsOptional() @IsIn(['company', 'individual']) type?: 'company' | 'individual';
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() companyName?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() billingAddress?: string;
  @IsOptional() @IsString() shippingAddress?: string;
  @IsOptional() @IsIn(PAYMENT_TERMS) paymentTerms?: PaymentTerms;
  @IsOptional() @IsBoolean() taxExempt?: boolean;
  @IsOptional() @IsString() assignedRep?: string;
  @IsOptional() @IsIn(['Active', 'Inactive']) status?: 'Active' | 'Inactive';
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class CreateProductDto {
  @IsString() sku!: string;
  @IsString() name!: string;
  @IsString() category!: string;
  @IsString() unit!: string;
  @IsNumber() @Min(0) unitPrice!: number;
  @IsNumber() @Min(0) cost!: number;
  @IsInt() @Min(0) stockQuantity!: number;
  @IsInt() @Min(0) reorderLevel!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class UpdateProductDto {
  @IsOptional() @IsString() sku?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() unit?: string;
  @IsOptional() @IsNumber() @Min(0) unitPrice?: number;
  @IsOptional() @IsNumber() @Min(0) cost?: number;
  @IsOptional() @IsInt() @Min(0) reorderLevel?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class AdjustStockDto {
  @IsString() type!: StockAdjustmentType;
  @IsInt() quantityChange!: number;
  @IsString() reason!: string;
  @IsOptional() @IsString() referenceId?: string | null;
}

export class LineItemDto {
  @IsString() productId!: string;
  @IsInt() @Min(1) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) unitPrice?: number;
}

export class CreateQuoteDto {
  @IsOptional() @IsString() quoteNumber?: string;
  @IsString() customerId!: string;
  @IsOptional() @IsString() leadId?: string | null;
  @IsOptional() @IsString() owner?: string;
  @IsString() issueDate!: string;
  @IsString() expiryDate!: string;
  @IsOptional() @IsIn(QUOTE_STATUSES) status?: QuoteStatus;
  @IsNumber() @Min(0) @Max(100) discountPercent!: number;
  @IsNumber() @Min(0) @Max(100) taxRate!: number;
  @IsOptional() @IsString() notes?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => LineItemDto)
  lineItems!: LineItemDto[];
}

export class UpdateQuoteDto {
  @IsOptional() @IsString() quoteNumber?: string;
  @IsOptional() @IsString() customerId?: string;
  @IsOptional() @IsString() owner?: string;
  @IsOptional() @IsString() issueDate?: string;
  @IsOptional() @IsString() expiryDate?: string;
  @IsOptional() @IsIn(QUOTE_STATUSES) status?: QuoteStatus;
  @IsOptional() @IsNumber() @Min(0) @Max(100) discountPercent?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) taxRate?: number;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LineItemDto)
  lineItems?: LineItemDto[];
}

export class UpdateQuoteStatusDto {
  @IsIn(QUOTE_STATUSES) status!: QuoteStatus;
}

export class CreateOrderDto {
  @IsString() customerId!: string;
  @IsOptional() @IsString() quoteId?: string | null;
  @IsOptional() @IsString() quoteNumber?: string | null;
  @IsOptional() @IsString() owner?: string;
  @IsOptional() @IsString() orderDate?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) discountPercent?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) taxRate?: number;
  @IsOptional() @IsString() notes?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => LineItemDto)
  lineItems!: LineItemDto[];
}

export class UpdateOrderStatusDto {
  @IsIn(ORDER_STATUSES) status!: OrderStatus;
}

export class UpdateOrderDeliveryDto {
  @IsIn(DELIVERY_STATUSES) deliveryStatus!: DeliveryStatus;
}

export class CreateInvoiceFromOrderDto {
  @IsOptional() @IsString() issueDate?: string;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsString() notes?: string;
}

export class RecordPaymentDto {
  @IsNumber() @Min(0.01) amount!: number;
  @IsString() date!: string;
  @IsIn(PAYMENT_METHODS) method!: PaymentMethod;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() notes?: string;
}

export class LegacyMigrationDto {
  @IsOptional() @IsArray() customers?: Array<Record<string, unknown>>;
  @IsOptional() @IsArray() leads?: Array<Record<string, unknown>>;
  @IsOptional() @IsArray() products?: Array<Record<string, unknown>>;
}
