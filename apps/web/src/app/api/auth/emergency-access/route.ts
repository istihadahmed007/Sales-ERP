import { NextResponse } from 'next/server';
import { executeEmergencyAccessPost } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await executeEmergencyAccessPost(req);
  const res = NextResponse.json(result.body, { status: result.status });
  for (const [key, value] of Object.entries(result.headers)) {
    res.headers.set(key, value);
  }
  for (const cookieStr of result.setCookies) {
    res.headers.append('Set-Cookie', cookieStr);
  }
  return res;
}
