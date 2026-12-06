export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    'Google sign-in is not configured on the server. Contact an administrator or use another sign-in option.',
  google_redirect_mismatch:
    'Google sign-in redirect URI does not match the web callback configuration.',
  google_redis_unavailable:
    'Google sign-in state store (Redis) is temporarily unavailable. Please try again shortly.',
  google_state_invalid:
    'Your Google sign-in session expired or failed validation. Please start again.',
  google_callback_failed: 'Google sign-in callback failed. Please try again.',
  google_email_unverified: 'Your Google account email address must be verified to sign in.',
  google_cancelled: 'Google sign-in was cancelled before completion.',
  google_failed: 'Google sign-in could not be completed. Please try again.',
  google_unavailable: 'Google sign-in is not configured or is temporarily unavailable.',
  google_api_unreachable:
    'Authentication API is temporarily unreachable for Google sign-in. Ensure the API service is running and reachable.',
  google_account_conflict: 'A different Google account is already linked to this email address.',
  account_suspended: 'This account is suspended or locked. Contact an administrator for assistance.',
};

export function resolveAuthErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return AUTH_ERROR_MESSAGES[code] ?? 'Authentication could not be completed. Please try again.';
}

export function resolveAuthNoticeMessage(reason: string | null | undefined): string | null {
  if (!reason) return null;
  if (reason === 'signed_out') return 'You have signed out and your session has been revoked.';
  if (reason === 'expired') return 'Your session expired or was revoked. Please sign in again.';
  if (reason === 'verified') return 'Your email address has been verified. You can sign in now.';
  if (reason === 'reset') return 'Your password has been updated. Sign in with your new password.';
  if (reason === 'bootstrapped') {
    return 'Platform Super Admin privileges initialized. Sign in again to open the Admin Console.';
  }
  return null;
}

export function normalizeUserNextPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
  if (
    trimmed === '/login' ||
    trimmed.startsWith('/login?') ||
    trimmed === '/admin/login' ||
    trimmed.startsWith('/admin/login?') ||
    trimmed.startsWith('/api/')
  ) {
    return fallback;
  }
  return trimmed;
}

export async function postPublicAuthJson<T = Record<string, unknown>>(
  endpoint: string,
  payload: unknown,
  fallbackError: string,
): Promise<{ ok: true; data: T | null } | { ok: false; message: string }> {
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error && err.message
          ? `Unable to reach authentication service: ${err.message}`
          : 'Unable to reach authentication service.',
    };
  }

  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    error?: { message?: string };
  } | null;

  if (!res.ok || !json?.success) {
    return {
      ok: false,
      message: json?.error?.message || `${fallbackError} (HTTP ${res.status})`,
    };
  }

  return { ok: true, data: json.data ?? null };
}
