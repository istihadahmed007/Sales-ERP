import { SetMetadata } from '@nestjs/common';

export const PLATFORM_OPERATOR_ONLY_KEY = 'platformOperatorOnly';

/**
 * Restricts a route or controller exclusively to verified server-side platform operators
 * (`User.isPlatformOperator = true`). Unauthenticated requests are blocked by `JwtAuthGuard`,
 * and authenticated non-operators are denied with 403 Forbidden by `PlatformOperatorGuard`.
 */
export const PlatformOperator = () => SetMetadata(PLATFORM_OPERATOR_ONLY_KEY, true);
