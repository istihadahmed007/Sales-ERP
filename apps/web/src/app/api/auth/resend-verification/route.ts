import { NextResponse } from 'next/server';
import { forwardPublicAuthPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/resend-verification',
    unreachableMessage:
      'Verification email service is temporarily unreachable. Ensure the NestJS API server is running.',
    fallbackErrorCode: 'RESEND_VERIFICATION_FAILED',
    fallbackErrorMessage: 'Unable to resend verification email',
  });

  return NextResponse.json(result.payload, { status: result.status });
}
