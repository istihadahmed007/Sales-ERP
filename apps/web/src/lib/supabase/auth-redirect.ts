/**
 * Validates and normalizes post-authentication redirect paths to prevent open redirects.
 * Only allows single-slash relative paths on the current origin (never `//evil.com`,
 * protocol URLs, or redirect loops back into `/login` or `/auth/callback`).
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = '/',
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\r') ||
    trimmed.includes('\n') ||
    trimmed.includes('\\')
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return fallback;
    }
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (
      parsed.pathname === '/login' ||
      parsed.pathname.startsWith('/auth/callback')
    ) {
      return fallback;
    }
    return normalized || fallback;
  } catch {
    return fallback;
  }
}
