import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@salesflow/contracts', '@salesflow/shared'],
  poweredByHeader: false,
};

export default nextConfig;
