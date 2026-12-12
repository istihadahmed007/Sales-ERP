import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OPTIONAL_ISO_DATE_RE = /^(|\d{4}-\d{2}-\d{2})$/;

const STOCK_ADJUSTMENT_TYPES: StockAdjustmentType[] = [
  'Restock',
  'Manual Adjustment',
  'Damage / Shrinkage',
  'Initial',
  'Order Allocation',
  'Order Cancellation',
];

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
  @IsOptional() @IsIn(PAYMENT_TERMS) defaultPaymentTerms?: PaymentTerms;
}

export class CreateLeadDto {
  @IsString() name!: string;
  @IsString() company!: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() source!: string;
  @IsOptional() @IsString() owner?: string;
  @IsNumber() @Min(0) estimatedValue!: number;
  @Matches(OPTIONAL_ISO_DATE_RE, { message: 'expectedCloseDate must be YYYY-MM-DD' })
  expectedCloseDate!: string;
  @IsIn(LEAD_STAGES) status!: LeadStage;
  @IsOptional() @IsString() notes?: string;
  @IsOptional()
  @Matches(OPTIONAL_ISO_DATE_RE, { message: 'nextFollowUp must be YYYY-MM-DD' })
  nextFollowUp?: string;
  @IsOptional()
  @ValidateIf((o) => o.customerId !== null && o.customerId !== undefined && o.customerId !== '')
  @IsUUID()
  customerId?: string | null;
  @IsOptional()
  @ValidateIf((o) => o.contactId !== null && o.contactId !== undefined && o.contactId !== '')
  @IsUUID()
  contactId?: string | null;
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
  @IsOptional()
  @Matches(OPTIONAL_ISO_DATE_RE, { message: 'expectedCloseDate must be YYYY-MM-DD' })
  expectedCloseDate?: string;
  @IsOptional() @IsIn(LEAD_STAGES) status?: LeadStage;
  @IsOptional() @IsString() notes?: string;
  @IsOptional()
  @Matches(OPTIONAL_ISO_DATE_RE, { message: 'nextFollowUp must be YYYY-MM-DD' })
  nextFollowUp?: string;
  @IsOptional()
  @ValidateIf((o) => o.customerId !== null && o.customerId !== undefined && o.customerId !== '')
  @IsUUID()
  customerId?: string | null;
  @IsOptional()
  @ValidateIf((o) => o.contactId !== null && o.contactId !== undefined && o.contactId !== '')
  @IsUUID()
  contactId?: string | null;
  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsBoolean() marketingOptIn?: boolean;
}

export class CreateFollowUpDto {
  @IsString() title!: string;
  @Matches(ISO_DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate!: string;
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
  @IsOptional()
  @ValidateIf((o) => o.contactId !== null && o.contactId !== undefined && o.contactId !== '')
  @IsUUID()
  contactId?: string | null;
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
  @IsOptional()
  @ValidateIf((o) => o.contactId !== null && o.contactId !== undefined && o.contactId !== '')
  @IsUUID()
  contactId?: string | null;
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
  @IsIn(STOCK_ADJUSTMENT_TYPES) type!: StockAdjustmentType;
  @IsInt() quantityChange!: number;
  @IsString() reason!: string;
  @IsOptional() @IsString() referenceId?: string | null;
}

export class LineItemDto {
  @IsUUID() productId!: string;
  @IsInt() @Min(1) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) unitPrice?: number;
}

export class CreateQuoteDto {
  @IsOptional() @IsString() quoteNumber?: string;
  @IsUUID() customerId!: string;
  @IsOptional()
  @ValidateIf((o) => o.leadId !== null && o.leadId !== undefined && o.leadId !== '')
  @IsUUID()
  leadId?: string | null;
  @IsOptional() @IsString() owner?: string;
  @Matches(ISO_DATE_RE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate!: string;
  @Matches(ISO_DATE_RE, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate!: string;
  @IsOptional() @IsIn(QUOTE_STATUSES) status?: QuoteStatus;
  @IsNumber() @Min(0) @Max(100) discountPercent!: number;
  @IsNumber() @Min(0) @Max(100) taxRate!: number;
  @IsOptional() @IsString() notes?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => LineItemDto)
  lineItems!: LineItemDto[];
}

export class UpdateQuoteDto {
  @IsOptional() @IsString() quoteNumber?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional()
  @ValidateIf((o) => o.leadId !== null && o.leadId !== undefined && o.leadId !== '')
  @IsUUID()
  leadId?: string | null;
  @IsOptional() @IsString() owner?: string;
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string;
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate?: string;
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
  @IsUUID() customerId!: string;
  @IsOptional()
  @ValidateIf((o) => o.quoteId !== null && o.quoteId !== undefined && o.quoteId !== '')
  @IsUUID()
  quoteId?: string | null;
  @IsOptional() @IsString() quoteNumber?: string | null;
  @IsOptional() @IsString() owner?: string;
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate?: string;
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
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string;
  @IsOptional()
  @Matches(ISO_DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;
  @IsOptional() @IsString() notes?: string;
}

export class RecordPaymentDto {
  @IsNumber() @Min(0.01) amount!: number;
  @Matches(ISO_DATE_RE, { message: 'date must be YYYY-MM-DD' })
  date!: string;
  @IsIn(PAYMENT_METHODS) method!: PaymentMethod;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() notes?: string;
}

export class LegacyMigrationDto {
  @IsOptional() @IsArray() customers?: Array<Record<string, unknown>>;
  @IsOptional() @IsArray() leads?: Array<Record<string, unknown>>;
  @IsOptional() @IsArray() products?: Array<Record<string, unknown>>;
}
