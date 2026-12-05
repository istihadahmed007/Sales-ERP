import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  ...(process.env.VERCEL ? {} : { output: 'standalone' as const }),
  ...(process.env.VERCEL && !process.env.NEXT_PUBLIC_API_URL
    ? { env: { NEXT_PUBLIC_API_SAME_ORIGIN: 'true' } }
    : {}),
  transpilePackages: ['@salesflow/contracts', '@salesflow/shared'],
  poweredByHeader: false,
};

export default nextConfig;
