import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PaymentMethod,
  TravelBookingStatus,
  TravelCostCategory,
  TravelDocumentType,
  TravelInquiryStatus,
  TravelPackageCategory,
  TravelSegmentStatus,
  TravelSupplierType,
  TravelVisaStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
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
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class TravelScopeQueryDto extends PaginationQueryDto {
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

export class CreateTravelInquiryDto {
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
  customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  assignedAgentUserId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  customerName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(254)
  customerEmail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  customerPhone?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  destination!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  departureDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  returnDate?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adultsCount?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  childrenCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedBudget?: number;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  syncCrmLead?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateTravelInquiryStatusDto {
  @ApiProperty({ enum: TravelInquiryStatus })
  @IsEnum(TravelInquiryStatus)
  status!: TravelInquiryStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  customerId?: string;
}

export class CreateTravelPackageDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  companyId!: string;

  @ApiProperty({ example: 'PKG-DXB-5D' })
  @IsString()
  @MaxLength(48)
  code!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(180)
  name!: string;

  @ApiPropertyOptional({ enum: TravelPackageCategory, default: TravelPackageCategory.LEISURE })
  @IsOptional()
  @IsEnum(TravelPackageCategory)
  category?: TravelPackageCategory;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  destination!: string;

  @ApiPropertyOptional({ default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationDays?: number;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiProperty({ example: 1850 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  basePrice!: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedCost?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  inclusionsJson?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  itineraryTemplateJson?: Array<{
    dayNumber: number;
    title: string;
    location?: string;
    activityTime?: string;
    description?: string;
  }>;
}

export class CreateTravelQuotationDto {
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
  inquiryId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  packageId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  customerId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  destination!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  departureDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  returnDate?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  travelerCount?: number;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiProperty({ example: 2500 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  sellingPrice!: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedCost?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateTravelBookingDto {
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
  inquiryId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  packageId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  customerId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  agentUserId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  destination!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  departureDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  returnDate?: string;

  @ApiPropertyOptional({ default: 'USD' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiProperty({ example: 3200 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  totalSellingAmount!: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ConfirmTravelBookingDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  agentUserId?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  createDefaultInstallments?: boolean;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  depositPercent?: number;
}

export class UpdateTravelBookingStatusDto {
  @ApiProperty({ enum: TravelBookingStatus })
  @IsEnum(TravelBookingStatus)
  status!: TravelBookingStatus;
}

export class AddTravelPassengerDto {
  @ApiProperty()
  @IsString()
  @MaxLength(160)
  fullName!: string;

  @ApiPropertyOptional({ default: 'ADULT' })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  passengerType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  passportNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  passportExpiry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  nationality?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  ticketNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  seatPreference?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isLeadPassenger?: boolean;
}

export class AddTravelFlightDto {
  @ApiProperty()
  @IsString()
  @MaxLength(16)
  airlineCode!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(32)
  flightNumber!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  pnrCode?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(12)
  originAirport!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(12)
  destinationAirport!: string;

  @ApiProperty()
  @IsDateString()
  departureAt!: string;

  @ApiProperty()
  @IsDateString()
  arrivalAt!: string;

  @ApiPropertyOptional({ default: 'ECONOMY' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  cabinClass?: string;

  @ApiPropertyOptional({ enum: TravelSegmentStatus, default: TravelSegmentStatus.RESERVED })
  @IsOptional()
  @IsEnum(TravelSegmentStatus)
  status?: TravelSegmentStatus;
}

export class AddTravelHotelDto {
  @ApiProperty()
  @IsString()
  @MaxLength(180)
  hotelName!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  city!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  confirmationNumber?: string;

  @ApiProperty()
  @IsDateString()
  checkInDate!: string;

  @ApiProperty()
  @IsDateString()
  checkOutDate!: string;

  @ApiPropertyOptional({ default: 'STANDARD' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  roomType?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  roomCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  mealPlan?: string;

  @ApiPropertyOptional({ enum: TravelSegmentStatus, default: TravelSegmentStatus.RESERVED })
  @IsOptional()
  @IsEnum(TravelSegmentStatus)
  status?: TravelSegmentStatus;
}

export class AddTravelSupplierReservationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  supplierId!: string;

  @ApiProperty({ enum: TravelSupplierType })
  @IsEnum(TravelSupplierType)
  supplierType!: TravelSupplierType;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  confirmationRef!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  serviceSummary!: string;

  @ApiProperty({ example: 900 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  costAmount!: number;

  @ApiPropertyOptional({ enum: TravelCostCategory })
  @IsOptional()
  @IsEnum(TravelCostCategory)
  costCategory?: TravelCostCategory;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  postApBill?: boolean;
}

export class AddTravelCostLineDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  supplierId?: string;

  @ApiProperty({ enum: TravelCostCategory })
  @IsEnum(TravelCostCategory)
  category!: TravelCostCategory;

  @ApiProperty()
  @IsString()
  @MaxLength(240)
  description!: string;

  @ApiProperty({ example: 450 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  costAmount!: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  postApBill?: boolean;
}

export class AddTravelItineraryItemDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  dayNumber!: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  itemOrder?: number;

  @ApiProperty()
  @IsString()
  @MaxLength(180)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(140)
  location?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  activityTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;
}

export class CreateTravelVisaCaseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  bookingId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  passengerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  assignedAgentUserId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  country!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  visaType!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  embassyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  appointmentAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateTravelVisaStatusDto {
  @ApiProperty({ enum: TravelVisaStatus })
  @IsEnum(TravelVisaStatus)
  status!: TravelVisaStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  applicationRef?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UploadTravelDocumentDto {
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
  bookingId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  passengerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  visaCaseId?: string;

  @ApiProperty({ enum: TravelDocumentType })
  @IsEnum(TravelDocumentType)
  documentType!: TravelDocumentType;

  @ApiProperty()
  @IsString()
  @MaxLength(180)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  documentNumber?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  fileName!: string;

  @ApiPropertyOptional({ default: 'application/pdf' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mimeType?: string;

  @ApiPropertyOptional({ default: 1024 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fileSizeBytes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  checksumSha256?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  storageUri?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;
}

export class CreateTravelInstallmentDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  title!: string;

  @ApiProperty()
  @IsDateString()
  dueDate!: string;

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amountDue!: number;
}

export class CollectTravelInstallmentDto {
  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.BANK_TRANSFER })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNumber?: string;
}

export class CreateTravelAgentCommissionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  bookingId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  agentUserId!: string;

  @ApiProperty({ example: 5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  ratePercent!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'If set, immediately pays out via bank' })
  @IsOptional()
  @IsUUID('4')
  bankAccountId?: string;
}
