import { NextResponse } from 'next/server';
import { forwardPublicAuthPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/verify-email',
    unreachableMessage:
      'Email verification service is temporarily unreachable. Ensure the NestJS API server is running.',
    fallbackErrorCode: 'VERIFICATION_FAILED',
    fallbackErrorMessage: 'Email verification failed',
  });

  return NextResponse.json(result.payload, { status: result.status });
}
