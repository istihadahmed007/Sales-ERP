import { Injectable, NestMiddleware } from '@nestjs/common';
import { API_CONSTANTS, generateCorrelationId, isNonEmptyString } from '@salesflow/shared';
import { NextFunction, Response } from 'express';
import { RequestWithContext } from '../decorators/tenant-context.decorator';

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const incomingId = req.header(API_CONSTANTS.HEADER_REQUEST_ID);
    const requestId = isNonEmptyString(incomingId) ? incomingId.trim() : generateCorrelationId();

    const tenantIdHeader = req.header(API_CONSTANTS.HEADER_TENANT_ID);
    const companyIdHeader = req.header(API_CONSTANTS.HEADER_COMPANY_ID);
    const branchIdHeader = req.header(API_CONSTANTS.HEADER_BRANCH_ID);

    req.correlationId = requestId;
    req.tenantContext = {
      requestId,
      tenantId: isNonEmptyString(tenantIdHeader) ? tenantIdHeader.trim() : undefined,
      companyId: isNonEmptyString(companyIdHeader) ? companyIdHeader.trim() : undefined,
      branchId: isNonEmptyString(branchIdHeader) ? branchIdHeader.trim() : undefined,
    };

    res.setHeader(API_CONSTANTS.HEADER_REQUEST_ID, requestId);
    next();
  }
}
