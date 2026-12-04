import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AccountSubType,
  AccountType,
  ArApDocumentType,
  CashFlowCategory,
  FiscalPeriodStatus,
  JournalEntryStatus,
  JournalSourceType,
  NormalBalance,
  PaymentMethod,
  PaymentType,
  PostingEventType,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class AccountingScopeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;
}

export class AccountQueryDto extends AccountingScopeQueryDto {
  @ApiPropertyOptional({ enum: AccountType })
  @IsOptional()
  @IsEnum(AccountType)
  accountType?: AccountType;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  activeOnly?: boolean;
}

export class BootstrapAccountingDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ example: 2026 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  fiscalYear?: number;
}

export class CreateAccountDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  parentId?: string;

  @ApiProperty({ example: '1150' })
  @IsString()
  @MaxLength(24)
  @Matches(/^[A-Z0-9-]+$/)
  code!: string;

  @ApiProperty({ example: 'Prepaid Insurance' })
  @IsString()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: AccountType })
  @IsEnum(AccountType)
  accountType!: AccountType;

  @ApiPropertyOptional({ enum: AccountSubType })
  @IsOptional()
  @IsEnum(AccountSubType)
  accountSubType?: AccountSubType;

  @ApiProperty({ enum: NormalBalance })
  @IsEnum(NormalBalance)
  normalBalance!: NormalBalance;

  @ApiPropertyOptional({ enum: CashFlowCategory, default: CashFlowCategory.OPERATING })
  @IsOptional()
  @IsEnum(CashFlowCategory)
  cashFlowCategory?: CashFlowCategory;

  @ApiPropertyOptional({ example: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowPosting?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowPosting?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;
}

export class ConfigureTaxAccountsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  outputAccountId?: string | null;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  inputAccountId?: string | null;
}

export class UpsertExchangeRateDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ example: 'EUR' })
  @IsString()
  @MaxLength(3)
  fromCurrency!: string;

  @ApiProperty({ example: 'USD' })
  @IsString()
  @MaxLength(3)
  toCurrency!: string;

  @ApiProperty({ example: 1.12 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  rate!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveDate?: string;
}

export class CreateFiscalYearDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ example: 2026 })
  @Type(() => Number)
  @IsNumber()
  year!: number;
}

export class CloseFiscalPeriodDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Optional Retained Earnings account override' })
  @IsOptional()
  @IsUUID('4')
  retainedEarningsAccountId?: string;
}

export class UpsertPostingRuleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ example: 'RULE_SALES_DEFAULT' })
  @IsString()
  @MaxLength(48)
  code!: string;

  @ApiProperty({ example: 'Standard Credit Sale Posting Rule' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiProperty({ enum: PostingEventType })
  @IsEnum(PostingEventType)
  eventType!: PostingEventType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  debitAccountId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  creditAccountId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  taxAccountId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  secondaryDebitAccountId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  secondaryCreditAccountId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requireApproval?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  autoPost?: boolean;
}

export class JournalQueryDto extends AccountingScopeQueryDto {
  @ApiPropertyOptional({ enum: JournalEntryStatus })
  @IsOptional()
  @IsEnum(JournalEntryStatus)
  status?: JournalEntryStatus;

  @ApiPropertyOptional({ enum: JournalSourceType })
  @IsOptional()
  @IsEnum(JournalSourceType)
  sourceType?: JournalSourceType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  fiscalPeriodId?: string;
}

export class JournalLineInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  accountId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  partyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  taxRateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({ example: 500 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  debitAmount!: number;

  @ApiProperty({ example: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  creditAmount!: number;
}

export class CreateJournalEntryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty()
  @IsDateString()
  entryDate!: string;

  @ApiPropertyOptional({ enum: JournalSourceType, default: JournalSourceType.MANUAL })
  @IsOptional()
  @IsEnum(JournalSourceType)
  sourceType?: JournalSourceType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNumber?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  description!: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  postImmediately?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;

  @ApiProperty({ type: [JournalLineInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalLineInputDto)
  lines!: JournalLineInputDto[];
}

export class RejectJournalDto {
  @ApiProperty()
  @IsString()
  @MaxLength(400)
  reason!: string;
}

export class ReverseJournalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  reversalDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  reason?: string;
}

export class CreateArInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  partyId!: string;

  @ApiPropertyOptional({ enum: ArApDocumentType, default: ArApDocumentType.INVOICE })
  @IsOptional()
  @IsEnum(ArApDocumentType)
  documentType?: ArApDocumentType;

  @ApiProperty()
  @IsDateString()
  issueDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  taxRateId?: string;

  @ApiPropertyOptional({ default: 0, description: 'Optional COGS amount to recognize alongside sale' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cogsAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;
}

export class CreateApBillDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  partyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  purchaseOrderId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  goodsReceiptId?: string;

  @ApiPropertyOptional({ enum: ArApDocumentType, default: ArApDocumentType.INVOICE })
  @IsOptional()
  @IsEnum(ArApDocumentType)
  documentType?: ArApDocumentType;

  @ApiProperty()
  @IsDateString()
  issueDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiProperty({ example: 500 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  taxRateId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional Debit GL account override (e.g., GRNI or Expense)' })
  @IsOptional()
  @IsUUID('4')
  debitAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vendorInvoiceNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;
}

export class CreateBankAccountDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  glAccountId!: string;

  @ApiProperty({ example: 'BANK-USD-01' })
  @IsString()
  @MaxLength(24)
  code!: string;

  @ApiProperty({ example: 'Main Operating Checking' })
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiProperty({ example: 'First National Bank' })
  @IsString()
  @MaxLength(120)
  bankName!: string;

  @ApiPropertyOptional({ example: '4821' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  accountNumberLast4?: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class PaymentAllocationInputDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  arInvoiceId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  apBillId?: string;

  @ApiProperty({ example: 250 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  allocatedAmount!: number;
}

export class CreatePaymentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ enum: PaymentType })
  @IsEnum(PaymentType)
  paymentType!: PaymentType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  partyId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  bankAccountId!: string;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.BANK_TRANSFER })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty()
  @IsDateString()
  paymentDate!: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiProperty({ example: 500 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional offset GL account when no AR/AP allocation applies' })
  @IsOptional()
  @IsUUID('4')
  offsetAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;

  @ApiPropertyOptional({ type: [PaymentAllocationInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationInputDto)
  allocations?: PaymentAllocationInputDto[];
}

export class AllocatePaymentDto {
  @ApiProperty({ type: [PaymentAllocationInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationInputDto)
  allocations!: PaymentAllocationInputDto[];
}

export class CreateExpenseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  vendorPartyId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  expenseAccountId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'If set, credits bank directly on posting; otherwise posts to AP' })
  @IsOptional()
  @IsUUID('4')
  paymentBankAccountId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  taxRateId?: string;

  @ApiProperty()
  @IsDateString()
  expenseDate!: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiProperty({ example: 120 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(400)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  receiptRef?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;
}

export class CreateCommissionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  salespersonUserId!: string;

  @ApiProperty({ example: 'INV-2026-0001' })
  @IsString()
  @MaxLength(80)
  sourceRef!: string;

  @ApiProperty({ example: 2000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  baseSalesAmount!: number;

  @ApiProperty({ example: 5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  commissionRatePercent!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  postingDate?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'If provided, immediately pays out via bank' })
  @IsOptional()
  @IsUUID('4')
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  idempotencyKey?: string;
}

export class BankStatementLineInputDto {
  @ApiProperty()
  @IsDateString()
  lineDate!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  reference?: string;

  @ApiProperty({ example: 500 })
  @Type(() => Number)
  @IsNumber()
  amount!: number;
}

export class CreateBankStatementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  bankAccountId!: string;

  @ApiProperty()
  @IsDateString()
  statementDate!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  openingBalance!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  closingBalance!: number;

  @ApiProperty({ type: [BankStatementLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BankStatementLineInputDto)
  lines!: BankStatementLineInputDto[];
}

export class MatchBankStatementLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  statementLineId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  journalLineId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  paymentId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional GL account to create bank fee/interest adjustment entry' })
  @IsOptional()
  @IsUUID('4')
  adjustmentAccountId?: string;
}

export class FinancialReportQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  accountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  toDate?: string;

  @ApiPropertyOptional({ enum: FiscalPeriodStatus })
  @IsOptional()
  @IsEnum(FiscalPeriodStatus)
  periodStatus?: FiscalPeriodStatus;
}
