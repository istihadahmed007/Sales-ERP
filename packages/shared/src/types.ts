import { APP_ENVIRONMENTS } from './constants';

export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

export interface TenantContext {
  requestId: string;
  tenantId?: string;
  companyId?: string;
  branchId?: string;
}

export interface ApiResponseMeta {
  requestId: string;
  timestamp: string;
  version: string;
  path?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ApiResponseMeta;
  pagination?: PaginationMeta;
}

export interface ApiErrorDetail {
  field?: string;
  code?: string;
  message: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  statusCode: number;
  details?: ApiErrorDetail[];
}

export interface ApiErrorEnvelope {
  success: false;
  error: ApiErrorBody;
  meta: ApiResponseMeta;
}

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;
