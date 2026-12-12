import { NextResponse } from 'next/server';
import { resolveServerPublicConfig } from '@/lib/runtime-config.server';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(resolveServerPublicConfig(), {
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
