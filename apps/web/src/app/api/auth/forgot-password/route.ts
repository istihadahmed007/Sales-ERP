import { NextResponse } from 'next/server';
import { forwardPublicAuthPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/forgot-password',
    unreachableMessage:
      'Password recovery service is temporarily unreachable. Ensure the NestJS API server is running.',
    fallbackErrorCode: 'FORGOT_PASSWORD_FAILED',
    fallbackErrorMessage: 'Unable to process password recovery request',
  });

  return NextResponse.json(result.payload, { status: result.status });
}
