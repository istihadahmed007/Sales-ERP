import { NextResponse } from 'next/server';
import { forwardPublicAuthPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/reset-password',
    unreachableMessage:
      'Password reset service is temporarily unreachable. Ensure the NestJS API server is running.',
    fallbackErrorCode: 'RESET_PASSWORD_FAILED',
    fallbackErrorMessage: 'Unable to reset password',
  });

  return NextResponse.json(result.payload, { status: result.status });
}
