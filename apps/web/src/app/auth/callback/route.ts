import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { getServerPublicConfig } from '@/lib/runtime-config';
import { sanitizeRedirectPath } from '@/lib/supabase/auth-redirect';
import { createClient } from '@/lib/supabase/server';

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]);

function buildLoginErrorUrl(origin: string, message: string): URL {
  const url = new URL('/login', origin);
  url.searchParams.set('error', message);
  return url;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  if (getServerPublicConfig().authMode === 'disabled') {
    return NextResponse.redirect(new URL('/', origin));
  }
  const oauthError =
    searchParams.get('error_description') || searchParams.get('error');
  if (oauthError) {
    return NextResponse.redirect(
      buildLoginErrorUrl(origin, oauthError.slice(0, 240)),
    );
  }

  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const typeParam = searchParams.get('type');
  const rawNext = searchParams.get('next');

  const defaultNext =
    typeParam === 'recovery' ? '/auth/reset-password' : '/';
  const safeNext = sanitizeRedirectPath(rawNext, defaultNext);

  try {
    const supabase = await createClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        return NextResponse.redirect(
          buildLoginErrorUrl(origin, error.message || 'Authentication callback failed.'),
        );
      }
      return NextResponse.redirect(new URL(safeNext, origin));
    }

    if (
      tokenHash &&
      typeParam &&
      ALLOWED_OTP_TYPES.has(typeParam as EmailOtpType)
    ) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: typeParam as EmailOtpType,
      });
      if (error) {
        return NextResponse.redirect(
          buildLoginErrorUrl(origin, error.message || 'Verification link is invalid or expired.'),
        );
      }
      return NextResponse.redirect(new URL(safeNext, origin));
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to complete authentication.';
    return NextResponse.redirect(buildLoginErrorUrl(origin, message));
  }

  return NextResponse.redirect(
    buildLoginErrorUrl(origin, 'Missing authentication verification code.'),
  );
}
