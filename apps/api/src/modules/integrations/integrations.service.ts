import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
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

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly contactsService: ContactsService,
    private readonly healthService: HealthService,
  ) {}

  private getEncryptionKey(): string {
    const key =
      this.configService.get<string>('INTEGRATION_ENCRYPTION_KEY') ??
      this.configService.get<string>('JWT_ACCESS_SECRET') ??
      '';
    if (!key || key.length < 16) {
      throw new ServiceUnavailableException(
        'INTEGRATION_ENCRYPTION_KEY is not configured on the API server.',
      );
    }
    return key;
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

  private signOAuthState(payload: {
    companyId: string;
    userId: string;
    provider: 'GOOGLE_CONTACTS' | 'GMAIL';
    exp: number;
  }): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const sig = createHmac('sha256', this.getEncryptionKey())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyOAuthState(state: string): {
    companyId: string;
    userId: string;
    provider: 'GOOGLE_CONTACTS' | 'GMAIL';
    exp: number;
  } {
    const parts = state.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('Invalid OAuth state parameter.');
    }
    const [encoded, sig] = parts;
    const expected = createHmac('sha256', this.getEncryptionKey())
      .update(encoded)
      .digest();
    const received = Buffer.from(sig, 'base64url');
    if (
      expected.length !== received.length ||
      !timingSafeEqual(expected, received)
    ) {
      throw new BadRequestException('OAuth state signature verification failed.');
    }
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as {
      companyId: string;
      userId: string;
      provider: 'GOOGLE_CONTACTS' | 'GMAIL';
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) {
      throw new BadRequestException('OAuth authorization session expired. Retry connecting.');
    }
    return parsed;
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
    const envSmtpHost = this.configService.get<string>('SMTP_HOST');
    const providers: IntegrationProvider[] = [
      'GOOGLE_CONTACTS',
      'GMAIL',
      'SMTP',
    ];

    const connections: IntegrationConnectionSummary[] = providers.map(
      (provider) => {
        const row = rows.find((r) => r.provider === provider);
        const configuredInEnv =
          provider === 'SMTP'
            ? true // SMTP can be configured dynamically per workspace in UI or via env
            : googleCfg.configured;

        let status: IntegrationStatus = 'DISCONNECTED';
        if (provider !== 'SMTP' && !configuredInEnv) {
          status = 'NOT_CONFIGURED';
        } else if (row) {
          status = row.status as IntegrationStatus;
        } else if (provider === 'SMTP' && !envSmtpHost) {
          status = 'DISCONNECTED';
        }

        const metadata =
          row && typeof row.metadataJson === 'object' && row.metadataJson
            ? (row.metadataJson as Record<string, unknown>)
            : {};

        return {
          provider,
          configuredInEnv,
          status,
          accountEmail: row?.accountEmail ?? null,
          displayName: row?.displayName ?? null,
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

    const verifiedState = this.verifyOAuthState(params.state);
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
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      token_type?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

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

    // Fetch real connected Google account email/profile
    const profileRes = await fetch(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      },
    );
    const profileJson = (await profileRes.json()) as {
      email?: string;
      name?: string;
    };

    const existing = await this.prisma.integrationConnection.findUnique({
      where: {
        companyId_provider: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
        },
      },
    });

    let previousRefreshToken: string | undefined;
    if (existing?.encryptedCredentials) {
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
    const grantedScopes = (tokenJson.scope ?? '').split(' ').filter(Boolean);

    await this.prisma.integrationConnection.upsert({
      where: {
        companyId_provider: {
          companyId: verifiedState.companyId,
          provider: verifiedState.provider,
        },
      },
      update: {
        status: 'CONNECTED',
        accountEmail: profileJson.email ?? null,
        displayName: profileJson.name ?? profileJson.email ?? null,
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
        accountEmail: profileJson.email ?? null,
        displayName: profileJson.name ?? profileJson.email ?? null,
        scopes: grantedScopes,
        encryptedCredentials,
        lastVerifiedAt: new Date(),
        connectedByUserId: verifiedState.userId,
      },
    });

    return `${appUrl}/settings?tab=integrations&connected=${verifiedState.provider}`;
  }

  async getValidGoogleAccessToken(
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
    });

    const refreshed = (await refreshRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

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
      const creds = await this.getSmtpCredentials(ctx.companyId);
      const transporter = nodemailer.createTransport({
        host: creds.host,
        port: creds.port,
        secure: creds.secure,
        auth: creds.user ? { user: creds.user, pass: creds.pass } : undefined,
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

    try {
      let pageToken: string | undefined;
      let useSyncToken = conn.syncCursor ?? undefined;

      do {
        const url = new URL(
          'https://people.googleapis.com/v1/people/me/connections',
        );
        url.searchParams.set(
          'personFields',
          'names,emailAddresses,phoneNumbers,organizations,addresses,biographies',
        );
        url.searchParams.set('pageSize', '200');
        url.searchParams.set('requestSyncToken', 'true');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        if (useSyncToken && !pageToken) {
          url.searchParams.set('syncToken', useSyncToken);
        }

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        // Google syncToken expires after 7 days -> 410 GONE -> retry full sync cleanly
        if (res.status === 410 && useSyncToken) {
          useSyncToken = undefined;
          pageToken = undefined;
          continue;
        }

        if (!res.ok) {
          const text = await res.text();
          throw new Error(
            `Google People API HTTP ${res.status}: ${text.slice(0, 300)}`,
          );
        }

        const payload = (await res.json()) as {
          connections?: GooglePeopleConnection[];
          nextPageToken?: string;
          nextSyncToken?: string;
        };

        for (const person of payload.connections ?? []) {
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
      } while (pageToken);

      const finishedAt = new Date();
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'CONNECTED',
          lastSyncAt: finishedAt,
          lastVerifiedAt: finishedAt,
          lastError: null,
          ...(nextSyncToken ? { syncCursor: nextSyncToken } : {}),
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
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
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

    const pass = input.pass && input.pass.length > 0 ? input.pass : previousPass;
    if (!pass) {
      throw new BadRequestException('SMTP password is required.');
    }

    const creds: SmtpCredentials = {
      host: input.host.trim(),
      port: Number(input.port) || 587,
      secure: Boolean(input.secure),
      user: input.user.trim(),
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
    });

    let verified = false;
    let verifyError: string | null = null;
    try {
      await transporter.verify();
      verified = true;
    } catch (err) {
      verifyError =
        err instanceof Error ? err.message : 'SMTP handshake verification failed.';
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

  async getSmtpCredentials(companyId: string): Promise<SmtpCredentials> {
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { companyId_provider: { companyId, provider: 'SMTP' } },
    });

    if (conn?.encryptedCredentials && conn.status !== 'DISCONNECTED') {
      return decryptSecretJson<SmtpCredentials>(
        conn.encryptedCredentials,
        this.getEncryptionKey(),
      );
    }

    // Fallback to environment SMTP config if provided
    const host = this.configService.get<string>('SMTP_HOST');
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');
    const fromEmail = this.configService.get<string>('EMAIL_FROM');
    if (host && user && pass && fromEmail) {
      return {
        host,
        port: this.configService.get<number>('SMTP_PORT') ?? 587,
        secure: this.configService.get<string>('SMTP_SECURE') === 'true',
        user,
        pass,
        fromEmail,
        fromName: fromEmail,
      };
    }

    throw new ServiceUnavailableException(
      'SMTP is not configured for this workspace.',
    );
  }

  async disconnect(ctx: CompanyContext, provider: IntegrationProvider) {
    await this.prisma.integrationConnection.updateMany({
      where: { companyId: ctx.companyId, provider },
      data: {
        status: 'DISCONNECTED',
        encryptedCredentials: null,
        syncCursor: null,
        lastError: null,
      },
    });
    return { disconnected: true, provider };
  }
}
