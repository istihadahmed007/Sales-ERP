import { NextResponse } from 'next/server';
import { executeDemoLoginPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await executeDemoLoginPost(req);
  const res = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  for (const cookie of result.setCookies) {
    res.headers.append('Set-Cookie', cookie);
  }
  return res;
}
