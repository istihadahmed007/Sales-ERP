import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthGuard, CompanyGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { SupabaseAuthService } from './supabase-auth.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    SupabaseAuthService,
    AuthService,
    AuthGuard,
    CompanyGuard,
    RolesGuard,
  ],
  exports: [
    SupabaseAuthService,
    AuthService,
    AuthGuard,
    CompanyGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
