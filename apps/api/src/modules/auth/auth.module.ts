import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthGuard, CompanyGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { DevWorkspaceService } from './dev-workspace.service';
import { SupabaseAuthService } from './supabase-auth.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    SupabaseAuthService,
    DevWorkspaceService,
    AuthService,
    AuthGuard,
    CompanyGuard,
    RolesGuard,
  ],
  exports: [
    SupabaseAuthService,
    DevWorkspaceService,
    AuthService,
    AuthGuard,
    CompanyGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
