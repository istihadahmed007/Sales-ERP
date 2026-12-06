import { NextResponse } from 'next/server';
import { executeGoogleOAuthCallback } from '@/lib/bff-auth';

export async function GET(req: Request) {
  const result = await executeGoogleOAuthCallback(req);
  const response = NextResponse.redirect(result.location, result.status);
  for (const [key, value] of Object.entries(result.headers)) {
    response.headers.set(key, value);
  }
  for (const cookie of result.setCookies) {
    response.headers.append('Set-Cookie', cookie);
  }
  return response;
}
