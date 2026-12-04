import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';
import { ApiErrorCode } from '@salesflow/contracts';
import { ApiErrorDetail } from '@salesflow/shared';

function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ApiErrorDetail[] {
  const details: ApiErrorDetail[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.constraints) {
      for (const [constraintKey, message] of Object.entries(error.constraints)) {
        details.push({
          field,
          code: constraintKey,
          message,
        });
      }
    }

    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }

  return details;
}

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: {
      enableImplicitConversion: true,
    },
    exceptionFactory: (validationErrors: ValidationError[]) => {
      return new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: flattenValidationErrors(validationErrors),
      });
    },
  });
}
