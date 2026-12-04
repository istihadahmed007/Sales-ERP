import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { ApiErrorCode } from '@salesflow/contracts';
import { ZodError, ZodSchema } from 'zod';

@Injectable()
export class ZodValidationPipe<TOutput = unknown> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<TOutput>) {}

  transform(value: unknown): TOutput {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: formatZodIssues(result.error),
      });
    }
    return result.data;
  }
}

export function formatZodIssues(error: ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    code: issue.code,
    message: issue.message,
  }));
}
