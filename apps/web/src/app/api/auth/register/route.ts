import { NextResponse } from 'next/server';
import { forwardPublicAuthPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/register',
    unreachableMessage:
      'Registration service is temporarily unreachable. Ensure the NestJS API server is running.',
    fallbackErrorCode: 'REGISTRATION_FAILED',
    fallbackErrorMessage: 'Registration failed',
  });

  return NextResponse.json(result.payload, { status: result.status });
}
