import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LoyaltyTransactionType,
  OnlineOrderStatus,
  RetailPaymentMethod,
  RetailPromotionType,
  RetailReturnSourceType,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class RetailScopeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  status?: string;
}

export class CreatePosTerminalDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  warehouseId!: string;

  @ApiProperty({ example: 'POS-01' })
  @IsString()
  @MaxLength(48)
  code!: string;

  @ApiProperty({ example: 'Flagship Front Counter' })
  @IsString()
  @MaxLength(120)
  name!: string;
}

export class OpenCashierSessionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  terminalId!: string;

  @ApiProperty({ example: 250 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  openingFloat!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;
}

export class CloseCashierSessionDto {
  @ApiProperty({ example: 420.5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  closingCountedCash!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;
}

export class BarcodeScanQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  warehouseId?: string;
}

export class RetailCheckoutLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  productId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}

export class CreatePosSaleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  sessionId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  customerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  promotionCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  redeemLoyaltyPoints?: number;

  @ApiProperty({ enum: RetailPaymentMethod, default: RetailPaymentMethod.CASH })
  @IsEnum(RetailPaymentMethod)
  paymentMethod!: RetailPaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  tenderedAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @ApiProperty({ type: [RetailCheckoutLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RetailCheckoutLineDto)
  lines!: RetailCheckoutLineDto[];
}

export class CreateOnlineOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  warehouseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  customerId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  shippingAddress!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  promotionCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  redeemLoyaltyPoints?: number;

  @ApiPropertyOptional({ enum: RetailPaymentMethod, default: RetailPaymentMethod.CARD })
  @IsOptional()
  @IsEnum(RetailPaymentMethod)
  paymentMethod?: RetailPaymentMethod;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  payImmediately?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  reserveImmediately?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @ApiProperty({ type: [RetailCheckoutLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RetailCheckoutLineDto)
  lines!: RetailCheckoutLineDto[];
}

export type OnlineFulfillmentAction =
  | 'RESERVE'
  | 'PICK'
  | 'PACK'
  | 'ASSIGN_DRIVER'
  | 'DISPATCH'
  | 'DELIVER'
  | 'CANCEL';

export class FulfillOnlineOrderDto {
  @ApiProperty({
    enum: ['RESERVE', 'PICK', 'PACK', 'ASSIGN_DRIVER', 'DISPATCH', 'DELIVER', 'CANCEL'],
  })
  @IsString()
  action!: OnlineFulfillmentAction;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  driverUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  trackingCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  vehicleInfo?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  collectPaymentOnDelivery?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;
}

export class RetailReturnLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  productId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  quantity!: number;
}

export class CreateRetailReturnDto {
  @ApiProperty({ enum: RetailReturnSourceType })
  @IsEnum(RetailReturnSourceType)
  sourceType!: RetailReturnSourceType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  sourceId!: string;

  @ApiProperty({ default: true })
  @IsOptional()
  @IsBoolean()
  restockItems?: boolean;

  @ApiPropertyOptional({ enum: RetailPaymentMethod, default: RetailPaymentMethod.CASH })
  @IsOptional()
  @IsEnum(RetailPaymentMethod)
  refundMethod?: RetailPaymentMethod;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  reason!: string;

  @ApiProperty({ type: [RetailReturnLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RetailReturnLineDto)
  lines!: RetailReturnLineDto[];
}

export class CreateRetailPromotionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ example: 'SUMMER15' })
  @IsString()
  @MaxLength(48)
  code!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(140)
  name!: string;

  @ApiProperty({ enum: RetailPromotionType })
  @IsEnum(RetailPromotionType)
  promotionType!: RetailPromotionType;

  @ApiProperty({ example: 15 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  discountValue!: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minOrderAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  maxDiscountAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

export class UpsertLoyaltyProgramDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  pointsPerCurrency!: number;

  @ApiProperty({ example: 0.05 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  currencyPerPoint!: number;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minRedeemPoints?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AdjustLoyaltyPointsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  customerId!: string;

  @ApiProperty({ enum: LoyaltyTransactionType })
  @IsEnum(LoyaltyTransactionType)
  txType!: LoyaltyTransactionType;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsInt()
  points!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export { OnlineOrderStatus };
