import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const publicOrigin = process.env.PUBLIC_SITE_ORIGIN?.trim();
const allowedOrigins = [
  '127.0.0.1:3000',
  'preview.daoyuan.mayuworld.com',
  'daoyuan.mayuworld.com',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix: '/workshop-static',
  allowedDevOrigins: ['127.0.0.1'],
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/catalog',
    '@daoyuan/catalog-data',
    '@daoyuan/schema',
  ],
  experimental: {
    serverActions: {
      allowedOrigins,
    },
  },
  turbopack: {
    root: monorepoRoot,
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Daoyuan-Zone', value: 'workshop' },
        ...(!publicOrigin ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] : []),
      ],
    }];
  },
};

export default nextConfig;
