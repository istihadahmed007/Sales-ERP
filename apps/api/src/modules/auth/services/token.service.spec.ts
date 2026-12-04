import { UnauthorizedException } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import { TokenService } from './token.service';

describe('TokenService', () => {
  const appConfig = {
    jwtAccessSecret: 'unit-test-access-secret-key-minimum-32-chars-01',
    jwtRefreshSecret: 'unit-test-refresh-secret-key-minimum-32-chars-02',
    jwtAccessTtlSeconds: 900,
    jwtRefreshTtlSeconds: 604800,
  } as AppConfigService;

  const tokenService = new TokenService(appConfig);

  it('issues distinct access and refresh tokens that cannot be substituted for one another', async () => {
    const access = await tokenService.signAccessToken({
      userId: 'user-1',
      sessionId: 'sess-1',
      tokenVersion: 1,
    });
    const refresh = await tokenService.signRefreshToken({
      userId: 'user-1',
      sessionId: 'sess-1',
      familyId: 'fam-1',
      generation: 1,
      tokenVersion: 1,
    });

    const verifiedAccess = await tokenService.verifyAccessToken(access.token);
    expect(verifiedAccess.sub).toBe('user-1');
    expect(verifiedAccess.sid).toBe('sess-1');
    expect(verifiedAccess.tokenType).toBe('access');

    const verifiedRefresh = await tokenService.verifyRefreshToken(refresh.token);
    expect(verifiedRefresh.fam).toBe('fam-1');
    expect(verifiedRefresh.gen).toBe(1);
    expect(verifiedRefresh.tokenType).toBe('refresh');

    // Cross-token substitution must fail
    await expect(tokenService.verifyAccessToken(refresh.token)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(tokenService.verifyRefreshToken(access.token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects expired tokens', async () => {
    const expired = await tokenService.signAccessToken({
      userId: 'user-1',
      sessionId: 'sess-1',
      tokenVersion: 1,
      ttlSeconds: -10,
    });

    await expect(tokenService.verifyAccessToken(expired.token)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
