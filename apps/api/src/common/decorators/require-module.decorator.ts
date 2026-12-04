import { SetMetadata } from '@nestjs/common';

export const REQUIRED_MODULE_KEY = 'salesflow:required_module';
export const RequireModule = (moduleKey: string) => SetMetadata(REQUIRED_MODULE_KEY, moduleKey);
