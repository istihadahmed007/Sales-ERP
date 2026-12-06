import { NextResponse } from 'next/server';
import { executeDemoResetPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await executeDemoResetPost(req);
  const res = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  for (const cookie of result.setCookies) {
    res.headers.append('Set-Cookie', cookie);
  }
  return res;
}
