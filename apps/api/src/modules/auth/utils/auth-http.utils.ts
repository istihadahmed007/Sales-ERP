import { ForbiddenException } from '@nestjs/common';
import { API_CONSTANTS } from '@salesflow/shared';
import { Request, Response } from 'express';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { AuthTokenPairResponse, RequestClientMeta } from '../services/auth.service';

export function assertAllowedBrowserOrigin(
  appConfig: AppConfigService,
  req: RequestWithContext,
): void {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite === 'cross-site') {
    throw new ForbiddenException('Cross-site cookie authentication request rejected');
  }

  const allowedOrigins = appConfig.corsOrigins;
  const originHeader = req.headers.origin;
  if (originHeader && typeof originHeader === 'string') {
    if (allowedOrigins.length === 0 || !allowedOrigins.includes(originHeader)) {
      throw new ForbiddenException('Cross-origin cookie authentication request rejected');
    }
    return;
  }

  const refererHeader = req.headers.referer;
  if (refererHeader && typeof refererHeader === 'string') {
    let refererOrigin: string;
    try {
      refererOrigin = new URL(refererHeader).origin;
    } catch {
      throw new ForbiddenException('Invalid referer on cookie authentication request');
    }
    if (allowedOrigins.length === 0 || !allowedOrigins.includes(refererOrigin)) {
      throw new ForbiddenException('Cross-origin referer authentication request rejected');
    }
  }
}

export function extractClientMeta(req: RequestWithContext & Request): RequestClientMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const ipAddress =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim()
      : req.ip || req.socket?.remoteAddress;
  return {
    ipAddress,
    userAgent: req.headers['user-agent'],
    requestId: req.correlationId,
  };
}

export function attachRefreshCookie(
  appConfig: AppConfigService,
  res: Response,
  authResult: AuthTokenPairResponse,
): void {
  res.cookie(API_CONSTANTS.REFRESH_COOKIE_NAME, authResult.refreshToken, {
    httpOnly: true,
    secure: appConfig.cookieSecure,
    sameSite: 'lax',
    expires: new Date(authResult.refreshExpiresAt),
    path: `/${appConfig.globalPrefix}/v${appConfig.defaultVersion}/auth`,
    ...(appConfig.cookieDomain ? { domain: appConfig.cookieDomain } : {}),
  });
}

export function clearRefreshCookie(appConfig: AppConfigService, res: Response): void {
  res.clearCookie(API_CONSTANTS.REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: appConfig.cookieSecure,
    sameSite: 'lax',
    path: `/${appConfig.globalPrefix}/v${appConfig.defaultVersion}/auth`,
    ...(appConfig.cookieDomain ? { domain: appConfig.cookieDomain } : {}),
  });
}
