import { Global, Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller';
import { ProfileController } from './controllers/profile.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PlatformOperatorGuard } from './guards/platform-operator.guard';
import { AuthService } from './services/auth.service';
import { GoogleOAuthService } from './services/google-oauth.service';
import { PasswordHasherService } from './services/password-hasher.service';
import { ProfileSessionService } from './services/profile-session.service';
import { TokenService } from './services/token.service';

@Global()
@Module({
  controllers: [AuthController, ProfileController],
  providers: [
    PasswordHasherService,
    TokenService,
    GoogleOAuthService,
    AuthService,
    ProfileSessionService,
    JwtAuthGuard,
    PlatformOperatorGuard,
  ],
  exports: [
    PasswordHasherService,
    TokenService,
    GoogleOAuthService,
    AuthService,
    JwtAuthGuard,
    PlatformOperatorGuard,
  ],
})
export class AuthModule {}
