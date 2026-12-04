import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ApiErrorCode } from '@salesflow/contracts';
import { JWTPayload, SignJWT, jwtVerify } from 'jose';
import crypto from 'node:crypto';
import { AppConfigService } from '../../../config/app-config.service';

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  sid: string;
  tv: number;
  tokenType: 'access';
}

export interface RefreshTokenClaims extends JWTPayload {
  sub: string;
  sid: string;
  fam: string;
  gen: number;
  tv: number;
  tokenType: 'refresh';
}

const TOKEN_ISSUER = 'salesflow-erp';
const TOKEN_AUDIENCE = 'salesflow-api';

@Injectable()
export class TokenService {
  private readonly accessSecretKey: Uint8Array;
  private readonly refreshSecretKey: Uint8Array;

  constructor(private readonly appConfig: AppConfigService) {
    this.accessSecretKey = new TextEncoder().encode(appConfig.jwtAccessSecret);
    this.refreshSecretKey = new TextEncoder().encode(appConfig.jwtRefreshSecret);
  }

  async signAccessToken(input: {
    userId: string;
    sessionId: string;
    tokenVersion: number;
    ttlSeconds?: number;
  }): Promise<{ token: string; expiresInSeconds: number }> {
    const ttl = input.ttlSeconds ?? this.appConfig.jwtAccessTtlSeconds;
    const token = await new SignJWT({
      sid: input.sessionId,
      tv: input.tokenVersion,
      tokenType: 'access',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setSubject(input.userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .sign(this.accessSecretKey);

    return { token, expiresInSeconds: ttl };
  }

  async signRefreshToken(input: {
    userId: string;
    sessionId: string;
    familyId: string;
    generation: number;
    tokenVersion: number;
    ttlSeconds?: number;
  }): Promise<{ token: string; expiresAt: Date }> {
    const ttl = input.ttlSeconds ?? this.appConfig.jwtRefreshTtlSeconds;
    const expiresAt = new Date(Date.now() + ttl * 1000);

    const token = await new SignJWT({
      sid: input.sessionId,
      fam: input.familyId,
      gen: input.generation,
      tv: input.tokenVersion,
      tokenType: 'refresh',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setSubject(input.userId)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .sign(this.refreshSecretKey);

    return { token, expiresAt };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.accessSecretKey, {
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
        algorithms: ['HS256'],
      });

      if (
        payload.tokenType !== 'access' ||
        typeof payload.sub !== 'string' ||
        typeof payload.sid !== 'string' ||
        typeof payload.tv !== 'number'
      ) {
        throw new Error('Malformed access token claims');
      }

      return payload as AccessTokenClaims;
    } catch {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired access token',
      });
    }
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.refreshSecretKey, {
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
        algorithms: ['HS256'],
      });

      if (
        payload.tokenType !== 'refresh' ||
        typeof payload.sub !== 'string' ||
        typeof payload.sid !== 'string' ||
        typeof payload.fam !== 'string' ||
        typeof payload.gen !== 'number' ||
        typeof payload.tv !== 'number'
      ) {
        throw new Error('Malformed refresh token claims');
      }

      return payload as RefreshTokenClaims;
    } catch {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired refresh token',
      });
    }
  }
}
