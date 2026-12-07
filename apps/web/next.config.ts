import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@salesflow/shared-types'],
};

export default nextConfig;
