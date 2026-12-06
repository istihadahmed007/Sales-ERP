import { NextResponse } from 'next/server';
import { executeDemoStatusGet } from '@/lib/bff-auth';

export async function GET(req: Request) {
  const result = await executeDemoStatusGet(req);
  const res = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  for (const cookie of result.setCookies) {
    res.headers.append('Set-Cookie', cookie);
  }
  return res;
}
