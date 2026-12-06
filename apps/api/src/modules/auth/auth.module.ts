import { Global, Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller';
import { DemoAuthController } from './controllers/demo-auth.controller';
import { ProfileController } from './controllers/profile.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PlatformOperatorGuard } from './guards/platform-operator.guard';
import { AuthService } from './services/auth.service';
import { DemoAuthService } from './services/demo-auth.service';
import { DemoSeederService } from './services/demo-seeder.service';
import { EmergencyAccessService } from './services/emergency-access.service';
import { GoogleOAuthService } from './services/google-oauth.service';
import { PasswordHasherService } from './services/password-hasher.service';
import { ProfileSessionService } from './services/profile-session.service';
import { TokenService } from './services/token.service';

@Global()
@Module({
  controllers: [AuthController, DemoAuthController, ProfileController],
  providers: [
    PasswordHasherService,
    TokenService,
    GoogleOAuthService,
    AuthService,
    DemoSeederService,
    DemoAuthService,
    EmergencyAccessService,
    ProfileSessionService,
    JwtAuthGuard,
    PlatformOperatorGuard,
  ],
  exports: [
    PasswordHasherService,
    TokenService,
    GoogleOAuthService,
    AuthService,
    DemoSeederService,
    DemoAuthService,
    EmergencyAccessService,
    JwtAuthGuard,
    PlatformOperatorGuard,
  ],
})
export class AuthModule {}
