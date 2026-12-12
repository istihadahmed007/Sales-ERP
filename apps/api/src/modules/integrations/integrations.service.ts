import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import nodemailer from 'nodemailer';
import type {
  IntegrationConnectionSummary,
  IntegrationProvider,
  IntegrationStatus,
  SyncLogSummary,
} from '@salesflow/shared-types';
import {
  decryptSecretJson,
  encryptSecretJson,
} from '../../common/utils/crypto.util';
import type { CompanyContext } from '../auth/auth.types';
import { ContactsService } from '../contacts/contacts.service';
import { HealthService } from '../health/health.service';
import { PrismaService } from '../prisma/prisma.service';

export interface GoogleOAuthCredentials {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  tokenType?: string;
  scope?: string;
}

export interface SmtpCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

interface GooglePeopleConnection {
  resourceName?: string;
  etag?: string;
  metadata?: { deleted?: boolean };
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
  organizations?: Array<{ name?: string; title?: string }>;
  addresses?: Array<{ formattedValue?: string }>;
  biographies?: Array<{ value?: string }>;
}

const GOOGLE_CONTACTS_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/contacts',
];

const GMAIL_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.send',
];

const FETCH_TIMEOUT_MS = 15_000;
const SMTP_TIMEOUT_OPTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
};

function isPrivateOrLoopbackHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipVer = isIP(host);
  if (ipVer === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVer === 6) {
    const normalized = host.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:169.254.') ||
      normalized.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

export function assertSafeSmtpHost(
  host: string,
  allowPrivate = false,
): string {
  const cleaned = host.trim();
  if (!cleaned || /[\s/\\@:?#]/.test(cleaned)) {
    throw new BadRequestException('Invalid SMTP hostname.');
  }
  if (!allowPrivate && isPrivateOrLoopbackHost(cleaned)) {
    throw new BadRequestException(
      'SMTP host cannot target localhost, loopback, link-local, or private network addresses.',
    );
  }
  return cleaned;
}

async function safeParseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return { error: text.slice(0, 300) } as unknown as T;
  }
}

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  private readonly refreshInFlight = new Map<
    string,
    Promise<{ accessToken: string; accountEmail: string }>
  >();
  private readonly usedOAuthNonces = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly contactsService: ContactsService,
    private readonly healthService: HealthService,
  ) {}

  private getEncryptionKey(): string {
    const key =
      this.configService.get<string>('INTEGRATION_ENCRYPTION_KEY') ?? '';
    if (!key || key.length < 16) {
      throw new ServiceUnavailableException(
        'INTEGRATION_ENCRYPTION_KEY (minimum 16 characters) must be configured on the API server.',
      );
    }
    return key;
  }

  private getOAuthStateKey(): Buffer {
    return createHash('sha256')
      .update(`salesflow:oauth-state:v1:${this.getEncryptionKey()}`)
      .digest();
  }

  private getGoogleConfig(): {
    configured: boolean;
    clientId?: string;
    clientSecret?: string;
    redirectUri: string;
  } {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET');
    const apiUrl = (
      this.configService.get<string>('API_URL') ?? 'http://localhost:4000'
    ).replace(/\/+$/, '');
    const redirectUri =
      this.configService.get<string>('GOOGLE_REDIRECT_URI') ??
      `${apiUrl}/api/v1/integrations/google/callback`;

    return {
      configured: Boolean(clientId && clientSecret),
      clientId,
      clientSecret,
      redirectUri,
    };
  }

  private pruneExpiredNonces(): void {
    const now = Date.now();
    for (const [nonce, exp] of this.usedOAuthNonces.entries()) {
      if (exp < now) this.usedOAuthNonces.delete(nonce);
    }
  }

  private signOAuthState(payload: {
    companyId: string;
    userId: string;
    provider: 'GOOGLE_CONTACTS' | 'GMAIL';
    nonce: string;
    exp: number;
  }): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const sig = createHmac('sha256', this.getOAuthStateKey())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyOAuthState(state: string): {
    companyId: string;
    userId: string;
    provider: 'GOOGLE_CONTACTS' | 'GMAIL';
    nonce: string;
    exp: number;
  } {
    const parts = state.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('Invalid OAuth state parameter.');
    }
    const [encoded, sig] = parts;
    const expected = createHmac('sha256', this.getOAuthStateKey())
      .update(encoded)
      .digest();
    const received = Buffer.from(sig, 'base64url');
    if (
      expected.length !== received.length ||
      !timingSafeEqual(expected, received)
    ) {
      throw new BadRequestException('OAuth state signature verification failed.');
    }

    let parsed: {
      companyId?: string;
      userId?: string;
      provider?: 'GOOGLE_CONTACTS' | 'GMAIL';
      nonce?: string;
      exp?: number;
    };
    try {
      parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as typeof parsed;
    } catch {
      throw new BadRequestException('Malformed OAuth state payload.');
    }

    if (
      !parsed.companyId ||
      !parsed.userId ||
      !parsed.nonce ||
      (parsed.provider !== 'GOOGLE_CONTACTS' && parsed.provider !== 'GMAIL')
    ) {
      throw new BadRequestException('Incomplete OAuth state payload.');
    }
    if (!parsed.exp || Date.now() > parsed.exp) {
      throw new BadRequestException(
        'OAuth authorization session expired. Retry connecting.',
      );
    }

    this.pruneExpiredNonces();
    if (this.usedOAuthNonces.has(parsed.nonce)) {
      throw new BadRequestException(
        'OAuth callback state was already consumed. Please start a fresh connection.',
      );
    }
    this.usedOAuthNonces.set(parsed.nonce, parsed.exp);

    return {
      companyId: parsed.companyId,
      userId: parsed.userId,
      provider: parsed.provider,
      nonce: parsed.nonce,
      exp: parsed.exp,
    };
  }

  private getEnvSmtpFallback(): SmtpCredentials | null {
    const host = this.configService.get<string>('SMTP_HOST')?.trim();
    const fromEmail = this.configService.get<string>('EMAIL_FROM')?.trim();
    if (!host || !fromEmail) return null;
    const user = this.configService.get<string>('SMTP_USER')?.trim() ?? '';
    const pass = this.configService.get<string>('SMTP_PASS') ?? '';
    const fromName =
      this.configService.get<string>('SMTP_FROM_NAME')?.trim() || fromEmail;
    return {
      host,
      port: this.configService.get<number>('SMTP_PORT') ?? 587,
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      user,
      pass,
      fromEmail,
      fromName,
    };
  }

  async getDashboard(ctx: CompanyContext): Promise<{
    infrastructure: Awaited<ReturnType<HealthService['getHealth']>>;
    connections: IntegrationConnectionSummary[];
    syncLogs: SyncLogSummary[];
    googleRedirectUri: string;
  }> {
    const [infrastructure, rows, syncRows] = await Promise.all([
      this.healthService.getHealth(),
      this.prisma.integrationConnection.findMany({
        where: { companyId: ctx.companyId },
      }),
      this.prisma.syncLog.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { startedAt: 'desc' },
        take: 15,
      }),
    ]);

    const googleCfg = this.getGoogleConfig();
    const envSmtp = this.getEnvSmtpFallback();
    const providers: IntegrationProvider[] = [
      'GOOGLE_CONTACTS',
      'GMAIL',
      'SMTP',
    ];

    const connections: IntegrationConnectionSummary[] = providers.map(
      (provider) => {
        const row = rows.find((r) => r.provider === provider);
        const configuredInEnv =
          provider === 'SMTP' ? true : googleCfg.configured;

        let status: IntegrationStatus = 'DISCONNECTED';
        if (provider !== 'SMTP' && !configuredInEnv) {
          status = 'NOT_CONFIGURED';
        } else if (row) {
          status = row.status as IntegrationStatus;
        } else if (provider === 'SMTP' && envSmtp) {
          status = 'CONNECTED';
        }

        const metadata =
          row && typeof row.metadataJson === 'object' && row.metadataJson
            ? (row.metadataJson as Record<string, unknown>)
            : {};

        return {
          provider,
          configuredInEnv,
          status,
          accountEmail:
            row?.accountEmail ??
            (provider === 'SMTP' && !row ? envSmtp?.fromEmail ?? null : null),
          displayName:
            row?.displayName ??
            (provider === 'SMTP' && !row ? envSmtp?.fromName ?? null : null),
          scopes: row?.scopes ?? [],
          lastVerifiedAt: row?.lastVerifiedAt?.toISOString() ?? null,
          lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
          lastError: row?.lastError ?? null,
          ...(provider === 'SMTP' && row
            ? {
                smtpConfig: {
                  host: String(metadata.host ?? ''),
                  port: Number(metadata.port ?? 587),
                  secure: Boolean(metadata.secure ?? false),
                  user: String(metadata.user ?? ''),
                  fromEmail: String(metadata.fromEmail ?? row.accountEmail ?? ''),
                  fromName: String(metadata.fromName ?? row.displayName ?? ''),
                  hasPassword: Boolean(row.encryptedCredentials),
                },
              }
            : {}),
        };
      },
    );

    const syncLogs: SyncLogSummary[] = syncRows.map((s) => ({
      id: s.id,
      provider: s.provider,
      status: s.status,
      importedCount: s.importedCount,
      updatedCount: s.updatedCount,
      skippedCount: s.skippedCount,
      conflictCount: s.conflictCount,
      errorMessage: s.errorMessage,
      startedAt: s.startedAt.toISOString(),
      finishedAt: s.finishedAt?.toISOString() ?? null,
    }));

    return {
      infrastructure,
      connections,
      syncLogs,
      googleRedirectUri: googleCfg.redirectUri,
    };
  }

  startGoogleOAuth(
    ctx: CompanyContext,
    provider: 'GOOGLE_CONTACTS' | 'GMAIL',
  ): { authUrl: string } {
    const cfg = this.getGoogleConfig();
    if (!cfg.configured || !cfg.clientId) {
      throw new ServiceUnavailableException(
        'Google OAuth credentials (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) are not configured on the server.',
      );
    }

    const scopes =
      provider === 'GOOGLE_CONTACTS' ? GOOGLE_CONTACTS_SCOPES : GMAIL_SCOPES;
    const state = this.signOAuthState({
      companyId: ctx.companyId,
      userId: ctx.userId,
      provider,
      nonce: randomBytes(16).toString('base64url'),
      exp: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });

    return {
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    };
  }

  async handleGoogleOAuthCallback(params: {
    code?: string;
    state?: string;
    error?: string;
  }): Promise<string> {
    const appUrl = (
      this.configService.get<string>('APP_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');

    if (params.error) {
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent(params.error)}`;
    }
    if (!params.code || !params.state) {
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent('Missing Google OAuth authorization code or state.')}`;
    }

    let verifiedState: ReturnType<IntegrationsService['verifyOAuthState']>;
    try {
      verifiedState = this.verifyOAuthState(params.state);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Invalid OAuth callback state.';
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent(msg)}`;
    }

    // Verify initiating user still holds an active Owner/Admin membership in the target company
    const activeMembership = await this.prisma.companyMembership.findFirst({
      where: {
        companyId: verifiedState.companyId,
        userId: verifiedState.userId,
        status: 'ACTIVE',
        role: { name: { in: ['Owner', 'Admin'] } },
      },
    });
    if (!activeMembership) {
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent('Authorizing user is no longer an active Owner or Admin in this workspace.')}`;
    }

    const cfg = this.getGoogleConfig();
    if (!cfg.configured || !cfg.clientId || !cfg.clientSecret) {
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent('Google OAuth client secrets are missing on the server.')}`;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: cfg.redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    const tokenJson = await safeParseJson<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      token_type?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    }>(tokenRes);

    if (!tokenRes.ok || !tokenJson.access_token) {
      const errMsg =
        tokenJson.error_description ||
        tokenJson.error ||
        'Google token exchange failed.';
      await this.prisma.integrationConnection.upsert({
        where: {
          companyId_provider: {
            companyId: verifiedState.companyId,
            provider: verifiedState.provider,
          },
        },
        update: {
          status: 'ERROR',
          lastError: errMsg,
        },
        create: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
          status: 'ERROR',
          lastError: errMsg,
        },
      });
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent(errMsg)}`;
    }

    // Verify required Google scope was actually granted
    const grantedScopes = (tokenJson.scope ?? '').split(' ').filter(Boolean);
    const requiredScope =
      verifiedState.provider === 'GOOGLE_CONTACTS'
        ? 'https://www.googleapis.com/auth/contacts'
        : 'https://www.googleapis.com/auth/gmail.send';
    if (grantedScopes.length > 0 && !grantedScopes.includes(requiredScope)) {
      const errMsg = `Required Google permission (${requiredScope}) was not granted. Please retry and approve access.`;
      await this.prisma.integrationConnection.upsert({
        where: {
          companyId_provider: {
            companyId: verifiedState.companyId,
            provider: verifiedState.provider,
          },
        },
        update: { status: 'NEEDS_REAUTH', lastError: errMsg },
        create: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
          status: 'NEEDS_REAUTH',
          lastError: errMsg,
        },
      });
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent(errMsg)}`;
    }

    // Fetch real connected Google account email/profile
    const profileRes = await fetch(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    const profileJson = profileRes.ok
      ? await safeParseJson<{ email?: string; name?: string }>(profileRes)
      : {};
    if (!profileRes.ok || !profileJson.email) {
      const errMsg =
        'Unable to verify connected Google account email address from Google UserInfo API.';
      await this.prisma.integrationConnection.upsert({
        where: {
          companyId_provider: {
            companyId: verifiedState.companyId,
            provider: verifiedState.provider,
          },
        },
        update: { status: 'ERROR', lastError: errMsg },
        create: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
          status: 'ERROR',
          lastError: errMsg,
        },
      });
      return `${appUrl}/settings?tab=integrations&oauthError=${encodeURIComponent(errMsg)}`;
    }

    const existing = await this.prisma.integrationConnection.findUnique({
      where: {
        companyId_provider: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
        },
      },
    });

    // Only reuse previous refresh token if reconnecting the exact same Google account
    let previousRefreshToken: string | undefined;
    if (
      existing?.encryptedCredentials &&
      existing.accountEmail?.toLowerCase() === profileJson.email.toLowerCase()
    ) {
      try {
        const prev = decryptSecretJson<GoogleOAuthCredentials>(
          existing.encryptedCredentials,
          this.getEncryptionKey(),
        );
        previousRefreshToken = prev.refreshToken;
      } catch {
        previousRefreshToken = undefined;
      }
    }

    const creds: GoogleOAuthCredentials = {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token ?? previousRefreshToken,
      expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
      tokenType: tokenJson.token_type,
      scope: tokenJson.scope,
    };

    const encryptedCredentials = encryptSecretJson(
      creds,
      this.getEncryptionKey(),
    );

    await this.prisma.integrationConnection.upsert({
      where: {
        companyId_provider: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
        },
      },
      update: {
        status: 'CONNECTED',
        accountEmail: profileJson.email,
        displayName: profileJson.name ?? profileJson.email,
        scopes: grantedScopes,
        encryptedCredentials,
        lastVerifiedAt: new Date(),
        lastError: null,
        connectedByUserId: verifiedState.userId,
      },
      create: {
        companyId: verifiedState.companyId,
        provider: verifiedState.provider,
        status: 'CONNECTED',
        accountEmail: profileJson.email,
        displayName: profileJson.name ?? profileJson.email,
        scopes: grantedScopes,
        encryptedCredentials,
        lastVerifiedAt: new Date(),
        connectedByUserId: verifiedState.userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        companyId: verifiedState.companyId,
        actorUserId: verifiedState.userId,
        action: 'integration.connected',
        entityType: 'integration',
        entityId: verifiedState.provider,
        afterJson: {
          provider: verifiedState.provider,
          accountEmail: profileJson.email,
        },
      },
    });

    return `${appUrl}/settings?tab=integrations&connected=${verifiedState.provider}`;
  }

  async getValidGoogleAccessToken(
    companyId: string,
    provider: 'GOOGLE_CONTACTS' | 'GMAIL',
  ): Promise<{ accessToken: string; accountEmail: string }> {
    const lockKey = `${companyId}:${provider}`;
    const existingRefresh = this.refreshInFlight.get(lockKey);
    if (existingRefresh) {
      return existingRefresh;
    }

    const work = this.resolveOrRefreshGoogleToken(companyId, provider);
    this.refreshInFlight.set(lockKey, work);
    try {
      return await work;
    } finally {
      this.refreshInFlight.delete(lockKey);
    }
  }

  private async resolveOrRefreshGoogleToken(
    companyId: string,
    provider: 'GOOGLE_CONTACTS' | 'GMAIL',
  ): Promise<{ accessToken: string; accountEmail: string }> {
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { companyId_provider: { companyId, provider } },
    });
    if (!conn || !conn.encryptedCredentials || conn.status === 'DISCONNECTED') {
      throw new ServiceUnavailableException(
        `${provider === 'GMAIL' ? 'Gmail' : 'Google Contacts'} is not connected for this workspace.`,
      );
    }

    const creds = decryptSecretJson<GoogleOAuthCredentials>(
      conn.encryptedCredentials,
      this.getEncryptionKey(),
    );

    if (creds.expiresAt > Date.now() + 60_000) {
      return {
        accessToken: creds.accessToken,
        accountEmail: conn.accountEmail ?? '',
      };
    }

    if (!creds.refreshToken) {
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'NEEDS_REAUTH',
          lastError: 'Access token expired and no refresh token is stored.',
        },
      });
      throw new ServiceUnavailableException(
        'Google access token expired. Please reconnect your Google account.',
      );
    }

    const cfg = this.getGoogleConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new ServiceUnavailableException(
        'Google OAuth credentials are missing on the server.',
      );
    }

    const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    const refreshed = await safeParseJson<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    }>(refreshRes);

    if (!refreshRes.ok || !refreshed.access_token) {
      const errMsg =
        refreshed.error_description ||
        refreshed.error ||
        'Failed to refresh Google OAuth token.';
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'NEEDS_REAUTH',
          lastError: errMsg,
        },
      });
      throw new ServiceUnavailableException(errMsg);
    }

    const updatedCreds: GoogleOAuthCredentials = {
      ...creds,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token ?? creds.refreshToken,
      expiresAt: Date.now() + (refreshed.expires_in ?? 3600) * 1000,
    };

    await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: 'CONNECTED',
        encryptedCredentials: encryptSecretJson(
          updatedCreds,
          this.getEncryptionKey(),
        ),
        lastError: null,
      },
    });

    return {
      accessToken: updatedCreds.accessToken,
      accountEmail: conn.accountEmail ?? '',
    };
  }

  async testConnection(
    ctx: CompanyContext,
    provider: IntegrationProvider,
  ): Promise<{ ok: boolean; detail: string; verifiedAt: string }> {
    const now = new Date();
    if (provider === 'SMTP') {
      const creds = await this.getSmtpCredentials(ctx.companyId, {
        allowErrorStatus: true,
      });
      const allowPrivate =
        this.configService.get<string>('ALLOW_PRIVATE_SMTP') === 'true';
      assertSafeSmtpHost(creds.host, allowPrivate);
      const transporter = nodemailer.createTransport({
        host: creds.host,
        port: creds.port,
        secure: creds.secure,
        auth: creds.user ? { user: creds.user, pass: creds.pass } : undefined,
        ...SMTP_TIMEOUT_OPTS,
      });
      try {
        await transporter.verify();
        await this.prisma.integrationConnection.updateMany({
          where: { companyId: ctx.companyId, provider: 'SMTP' },
          data: {
            status: 'CONNECTED',
            lastVerifiedAt: now,
            lastError: null,
          },
        });
        return {
          ok: true,
          detail: `SMTP handshake verified against ${creds.host}:${creds.port}.`,
          verifiedAt: now.toISOString(),
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'SMTP verification failed';
        await this.prisma.integrationConnection.updateMany({
          where: { companyId: ctx.companyId, provider: 'SMTP' },
          data: { status: 'ERROR', lastError: msg },
        });
        throw new BadRequestException(`SMTP connection failed: ${msg}`);
      } finally {
        transporter.close();
      }
    }

    const { accessToken, accountEmail } = await this.getValidGoogleAccessToken(
      ctx.companyId,
      provider,
    );

    const probeUrl =
      provider === 'GOOGLE_CONTACTS'
        ? 'https://people.googleapis.com/v1/people/me/connections?personFields=names&pageSize=1'
        : 'https://gmail.googleapis.com/gmail/v1/users/me/profile';

    const probeRes = await fetch(probeUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!probeRes.ok) {
      const bodyText = await probeRes.text();
      await this.prisma.integrationConnection.updateMany({
        where: { companyId: ctx.companyId, provider },
        data: {
          status: probeRes.status === 401 ? 'NEEDS_REAUTH' : 'ERROR',
          lastError: `HTTP ${probeRes.status}: ${bodyText.slice(0, 300)}`,
        },
      });
      throw new BadRequestException(
        `${provider} probe failed with HTTP ${probeRes.status}.`,
      );
    }

    await this.prisma.integrationConnection.updateMany({
      where: { companyId: ctx.companyId, provider },
      data: {
        status: 'CONNECTED',
        lastVerifiedAt: now,
        lastError: null,
      },
    });

    return {
      ok: true,
      detail: `Verified live connection for ${accountEmail || provider}.`,
      verifiedAt: now.toISOString(),
    };
  }

  async sendSmtpTestEmail(
    ctx: CompanyContext,
    toEmail?: string,
  ): Promise<{ ok: boolean; messageId: string; toEmail: string }> {
    const recipient = (toEmail || ctx.userEmail || '').trim();
    if (!recipient || !recipient.includes('@')) {
      throw new BadRequestException(
        'A valid recipient email address is required for SMTP test delivery.',
      );
    }
    const creds = await this.getSmtpCredentials(ctx.companyId, {
      allowErrorStatus: true,
    });
    const allowPrivate =
      this.configService.get<string>('ALLOW_PRIVATE_SMTP') === 'true';
    assertSafeSmtpHost(creds.host, allowPrivate);

    const safeFromName = creds.fromName.replace(/[\r\n"]/g, '').trim() || creds.fromEmail;
    const transporter = nodemailer.createTransport({
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      auth: creds.user ? { user: creds.user, pass: creds.pass } : undefined,
      ...SMTP_TIMEOUT_OPTS,
    });

    try {
      await transporter.verify();
      const info = await transporter.sendMail({
        from: `"${safeFromName}" <${creds.fromEmail}>`,
        to: recipient,
        subject: 'SalesFlow ERP — SMTP Verification Test Email',
        text: `This is a real SMTP verification email sent by SalesFlow ERP from ${creds.host}:${creds.port} at ${new Date().toISOString()}.`,
        html: `<p>This is a real <strong>SMTP verification email</strong> sent by SalesFlow ERP from <code>${creds.host}:${creds.port}</code> at ${new Date().toISOString()}.</p>`,
      });
      await this.prisma.integrationConnection.updateMany({
        where: { companyId: ctx.companyId, provider: 'SMTP' },
        data: {
          status: 'CONNECTED',
          lastVerifiedAt: new Date(),
          lastError: null,
        },
      });
      return {
        ok: true,
        messageId: info.messageId,
        toEmail: recipient,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP test delivery failed.';
      await this.prisma.integrationConnection.updateMany({
        where: { companyId: ctx.companyId, provider: 'SMTP' },
        data: { status: 'ERROR', lastError: msg },
      });
      throw new BadRequestException(`SMTP test email failed: ${msg}`);
    } finally {
      transporter.close();
    }
  }

  async syncGoogleContacts(
    ctx: CompanyContext,
    overwriteManual: boolean = false,
  ): Promise<SyncLogSummary> {
    const { accessToken } = await this.getValidGoogleAccessToken(
      ctx.companyId,
      'GOOGLE_CONTACTS',
    );
    const conn = await this.prisma.integrationConnection.findUniqueOrThrow({
      where: {
        companyId_provider: {
          companyId: ctx.companyId,
          provider: 'GOOGLE_CONTACTS',
        },
      },
    });

    const syncLog = await this.prisma.syncLog.create({
      data: {
        companyId: ctx.companyId,
        provider: 'GOOGLE_CONTACTS',
        status: 'RUNNING',
        triggeredByUserId: ctx.userId,
      },
    });

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let conflictCount = 0;
    let nextSyncToken: string | undefined;
    let resetCursor = false;

    try {
      let pageToken: string | undefined;
      // Full sync when overwriteManual is requested so locked fields are refreshed
      let useSyncToken = overwriteManual ? undefined : (conn.syncCursor ?? undefined);
      let retriedAfter410 = false;

      while (true) {
        const url = new URL(
          'https://people.googleapis.com/v1/people/me/connections',
        );
        url.searchParams.set(
          'personFields',
          'names,emailAddresses,phoneNumbers,organizations,addresses,biographies,metadata',
        );
        url.searchParams.set('pageSize', '200');
        url.searchParams.set('requestSyncToken', 'true');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        if (useSyncToken) url.searchParams.set('syncToken', useSyncToken);

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });

        // Google syncToken expires after 7 days -> 410 GONE -> clear cursor and retry full sync cleanly
        if (res.status === 410 && useSyncToken && !retriedAfter410) {
          useSyncToken = undefined;
          pageToken = undefined;
          retriedAfter410 = true;
          resetCursor = true;
          continue;
        }

        if (res.status === 401) {
          const text = await res.text();
          await this.prisma.integrationConnection.update({
            where: { id: conn.id },
            data: {
              status: 'NEEDS_REAUTH',
              lastError: `Google authorization expired (HTTP 401): ${text.slice(0, 200)}`,
            },
          });
          throw new Error('Google Contacts authorization expired. Reconnect Google Contacts.');
        }

        if (!res.ok) {
          const text = await res.text();
          throw new Error(
            `Google People API HTTP ${res.status}: ${text.slice(0, 300)}`,
          );
        }

        const payload = await safeParseJson<{
          connections?: GooglePeopleConnection[];
          nextPageToken?: string;
          nextSyncToken?: string;
        }>(res);

        for (const person of payload.connections ?? []) {
          if (person.metadata?.deleted) {
            skippedCount += 1;
            continue;
          }

          const fullName = person.names?.[0]?.displayName?.trim() || '';
          const email = person.emailAddresses?.[0]?.value?.trim() || null;
          const phone =
            person.phoneNumbers?.[0]?.canonicalForm?.trim() ||
            person.phoneNumbers?.[0]?.value?.trim() ||
            null;
          const companyName = person.organizations?.[0]?.name?.trim() || null;
          const jobTitle = person.organizations?.[0]?.title?.trim() || null;
          const address = person.addresses?.[0]?.formattedValue?.trim() || null;
          const notes = person.biographies?.[0]?.value?.trim() || null;

          if (!fullName && !email && !phone) {
            skippedCount += 1;
            continue;
          }

          const result = await this.contactsService.upsertWithDedupe(
            ctx.companyId,
            {
              fullName: fullName || email || phone || 'Google Contact',
              companyName,
              jobTitle,
              email,
              phone,
              address,
              notes,
              googleResourceName: person.resourceName ?? null,
              googleEtag: person.etag ?? null,
            },
            { source: 'GOOGLE_CONTACTS', overwriteManual },
          );

          if (result.action === 'created') importedCount += 1;
          else if (result.action === 'updated') updatedCount += 1;
          else skippedCount += 1;
          if (result.skippedManualFields.length > 0) conflictCount += 1;
        }

        pageToken = payload.nextPageToken;
        if (payload.nextSyncToken) {
          nextSyncToken = payload.nextSyncToken;
        }
        if (!pageToken) {
          break;
        }
      }

      const finishedAt = new Date();
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'CONNECTED',
          lastSyncAt: finishedAt,
          lastVerifiedAt: finishedAt,
          lastError: null,
          ...(nextSyncToken
            ? { syncCursor: nextSyncToken }
            : resetCursor
              ? { syncCursor: null }
              : {}),
        },
      });

      const updatedLog = await this.prisma.syncLog.update({
        where: { id: syncLog.id },
        data: {
          status: 'SUCCEEDED',
          importedCount,
          updatedCount,
          skippedCount,
          conflictCount,
          finishedAt,
        },
      });

      return {
        id: updatedLog.id,
        provider: updatedLog.provider,
        status: updatedLog.status,
        importedCount: updatedLog.importedCount,
        updatedCount: updatedLog.updatedCount,
        skippedCount: updatedLog.skippedCount,
        conflictCount: updatedLog.conflictCount,
        errorMessage: updatedLog.errorMessage,
        startedAt: updatedLog.startedAt.toISOString(),
        finishedAt: updatedLog.finishedAt?.toISOString() ?? null,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Contacts sync failed';
      await this.prisma.integrationConnection.updateMany({
        where: { id: conn.id, status: { not: 'NEEDS_REAUTH' } },
        data: { status: 'ERROR', lastError: msg },
      });
      await this.prisma.syncLog.update({
        where: { id: syncLog.id },
        data: {
          status: 'FAILED',
          errorMessage: msg,
          importedCount,
          updatedCount,
          skippedCount,
          conflictCount,
          finishedAt: new Date(),
        },
      });
      throw new BadRequestException(msg);
    }
  }

  /**
   * Exports ERP contacts to the connected Google Contacts account via the real People API.
   */
  async exportContactsToGoogle(
    ctx: CompanyContext,
    contactIds?: string[],
  ): Promise<{ exportedCount: number; updatedCount: number; skippedCount: number }> {
    const { accessToken } = await this.getValidGoogleAccessToken(
      ctx.companyId,
      'GOOGLE_CONTACTS',
    );

    const contacts = await this.prisma.contact.findMany({
      where: {
        companyId: ctx.companyId,
        ...(contactIds && contactIds.length > 0
          ? { id: { in: contactIds } }
          : {}),
      },
      orderBy: { fullName: 'asc' },
      take: 250,
    });

    let exportedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const contact of contacts) {
      if (!contact.fullName && !contact.email && !contact.phone) {
        skippedCount += 1;
        continue;
      }

      const [givenName, ...rest] = contact.fullName.trim().split(/\s+/);
      const familyName = rest.join(' ');
      const personBody: Record<string, unknown> = {
        names: [{ givenName: givenName || contact.fullName, familyName }],
        ...(contact.email ? { emailAddresses: [{ value: contact.email }] } : {}),
        ...(contact.phone ? { phoneNumbers: [{ value: contact.phone }] } : {}),
        ...(contact.companyName || contact.jobTitle
          ? {
              organizations: [
                {
                  name: contact.companyName ?? undefined,
                  title: contact.jobTitle ?? undefined,
                },
              ],
            }
          : {}),
        ...(contact.address
          ? { addresses: [{ formattedValue: contact.address }] }
          : {}),
        ...(contact.notes ? { biographies: [{ value: contact.notes }] } : {}),
      };

      if (contact.googleResourceName && contact.googleEtag) {
        const res = await fetch(
          `https://people.googleapis.com/v1/${contact.googleResourceName}:updateContact?updatePersonFields=names,emailAddresses,phoneNumbers,organizations,addresses,biographies`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ...personBody,
              etag: contact.googleEtag,
            }),
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          },
        );
        if (res.ok) {
          const updated = await safeParseJson<{
            resourceName?: string;
            etag?: string;
          }>(res);
          await this.prisma.contact.update({
            where: { id: contact.id },
            data: {
              googleEtag: updated.etag ?? contact.googleEtag,
              lastSyncedAt: new Date(),
            },
          });
          updatedCount += 1;
          continue;
        }
        if (res.status === 401) {
          throw new BadRequestException(
            'Google Contacts authorization expired. Please reconnect Google Contacts.',
          );
        }
        skippedCount += 1;
      } else {
        const res = await fetch(
          'https://people.googleapis.com/v1/people:createContact',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(personBody),
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          },
        );
        if (!res.ok) {
          if (res.status === 401) {
            throw new BadRequestException(
              'Google Contacts authorization expired. Please reconnect Google Contacts.',
            );
          }
          skippedCount += 1;
          continue;
        }
        const created = await safeParseJson<{
          resourceName?: string;
          etag?: string;
        }>(res);
        await this.prisma.contact.update({
          where: { id: contact.id },
          data: {
            googleResourceName: created.resourceName ?? contact.googleResourceName,
            googleEtag: created.etag ?? contact.googleEtag,
            lastSyncedAt: new Date(),
          },
        });
        exportedCount += 1;
      }
    }

    return { exportedCount, updatedCount, skippedCount };
  }

  async saveSmtpConfig(
    ctx: CompanyContext,
    input: {
      host: string;
      port: number;
      secure: boolean;
      user: string;
      pass?: string;
      fromEmail: string;
      fromName?: string;
    },
  ) {
    const allowPrivate =
      this.configService.get<string>('ALLOW_PRIVATE_SMTP') === 'true';
    const safeHost = assertSafeSmtpHost(input.host, allowPrivate);

    const existing = await this.prisma.integrationConnection.findUnique({
      where: {
        companyId_provider: { companyId: ctx.companyId, provider: 'SMTP' },
      },
    });

    let previousPass = '';
    if (existing?.encryptedCredentials) {
      try {
        const prev = decryptSecretJson<SmtpCredentials>(
          existing.encryptedCredentials,
          this.getEncryptionKey(),
        );
        previousPass = prev.pass;
      } catch {
        previousPass = '';
      }
    }

    const trimmedUser = input.user.trim();
    const pass = input.pass && input.pass.length > 0 ? input.pass : previousPass;
    if (trimmedUser && !pass) {
      throw new BadRequestException(
        'SMTP password is required when an SMTP username is specified.',
      );
    }

    const creds: SmtpCredentials = {
      host: safeHost,
      port: Number(input.port) || 587,
      secure: Boolean(input.secure),
      user: trimmedUser,
      pass,
      fromEmail: input.fromEmail.trim(),
      fromName: input.fromName?.trim() || input.fromEmail.trim(),
    };

    // Perform real SMTP connection verification BEFORE marking CONNECTED
    const transporter = nodemailer.createTransport({
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      auth: creds.user ? { user: creds.user, pass: creds.pass } : undefined,
      ...SMTP_TIMEOUT_OPTS,
    });

    let verified = false;
    let verifyError: string | null = null;
    try {
      await transporter.verify();
      verified = true;
    } catch (err) {
      verifyError =
        err instanceof Error ? err.message : 'SMTP handshake verification failed.';
    } finally {
      transporter.close();
    }

    const encryptedCredentials = encryptSecretJson(
      creds,
      this.getEncryptionKey(),
    );

    await this.prisma.integrationConnection.upsert({
      where: {
        companyId_provider: { companyId: ctx.companyId, provider: 'SMTP' },
      },
      update: {
        status: verified ? 'CONNECTED' : 'ERROR',
        accountEmail: creds.fromEmail,
        displayName: creds.fromName,
        encryptedCredentials,
        lastVerifiedAt: verified ? new Date() : null,
        lastError: verifyError,
        metadataJson: {
          host: creds.host,
          port: creds.port,
          secure: creds.secure,
          user: creds.user,
          fromEmail: creds.fromEmail,
          fromName: creds.fromName,
        },
        connectedByUserId: ctx.userId,
      },
      create: {
        companyId: ctx.companyId,
        provider: 'SMTP',
        status: verified ? 'CONNECTED' : 'ERROR',
        accountEmail: creds.fromEmail,
        displayName: creds.fromName,
        encryptedCredentials,
        lastVerifiedAt: verified ? new Date() : null,
        lastError: verifyError,
        metadataJson: {
          host: creds.host,
          port: creds.port,
          secure: creds.secure,
          user: creds.user,
          fromEmail: creds.fromEmail,
          fromName: creds.fromName,
        },
        connectedByUserId: ctx.userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: 'integration.smtp_configured',
        entityType: 'integration',
        entityId: 'SMTP',
        afterJson: {
          host: creds.host,
          port: creds.port,
          secure: creds.secure,
          fromEmail: creds.fromEmail,
          verified,
        },
      },
    });

    if (!verified) {
      throw new BadRequestException(
        `SMTP credentials saved, but connection verification failed: ${verifyError}`,
      );
    }

    return {
      ok: true,
      detail: `SMTP connected and verified (${creds.host}:${creds.port}).`,
    };
  }

  async getSmtpCredentials(
    companyId: string,
    options?: { allowErrorStatus?: boolean },
  ): Promise<SmtpCredentials> {
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { companyId_provider: { companyId, provider: 'SMTP' } },
    });

    const usableStatus = options?.allowErrorStatus
      ? conn?.status !== 'DISCONNECTED'
      : conn?.status === 'CONNECTED';

    if (conn?.encryptedCredentials && usableStatus) {
      return decryptSecretJson<SmtpCredentials>(
        conn.encryptedCredentials,
        this.getEncryptionKey(),
      );
    }

    const envSmtp = this.getEnvSmtpFallback();
    if (envSmtp) {
      return envSmtp;
    }

    throw new ServiceUnavailableException(
      'SMTP is not connected and verified for this workspace.',
    );
  }

  async disconnect(ctx: CompanyContext, provider: IntegrationProvider) {
    const existing = await this.prisma.integrationConnection.findUnique({
      where: { companyId_provider: { companyId: ctx.companyId, provider } },
    });

    // Best-effort revocation of Google OAuth tokens before clearing credentials
    if (
      existing?.encryptedCredentials &&
      (provider === 'GMAIL' || provider === 'GOOGLE_CONTACTS')
    ) {
      try {
        const creds = decryptSecretJson<GoogleOAuthCredentials>(
          existing.encryptedCredentials,
          this.getEncryptionKey(),
        );
        const tokenToRevoke = creds.refreshToken || creds.accessToken;
        if (tokenToRevoke) {
          await fetch(
            `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              signal: AbortSignal.timeout(5_000),
            },
          ).catch(() => undefined);
        }
      } catch {
        // Ignore decryption/revocation errors on disconnect
      }
    }

    await this.prisma.integrationConnection.updateMany({
      where: { companyId: ctx.companyId, provider },
      data: {
        status: 'DISCONNECTED',
        encryptedCredentials: null,
        syncCursor: null,
        lastError: null,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: 'integration.disconnected',
        entityType: 'integration',
        entityId: provider,
      },
    });

    return { disconnected: true, provider };
  }
}
