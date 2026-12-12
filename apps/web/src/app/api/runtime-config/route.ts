import { NextResponse } from 'next/server';
import { getServerPublicConfig } from '@/lib/runtime-config';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(getServerPublicConfig(), {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
