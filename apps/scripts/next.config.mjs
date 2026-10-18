import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix: '/scripts-static',
  allowedDevOrigins: ['127.0.0.1'],
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Daoyuan-Zone', value: 'scripts' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        { key: 'Cache-Control', value: 'no-store' },
        { key: 'Access-Control-Allow-Origin', value: '*' },
        { key: 'Access-Control-Allow-Methods', value: 'GET, HEAD, OPTIONS' },
        { key: 'X-Content-Type-Options', value: 'nosniff' }
      ],
    }];
  },
};

export default nextConfig;
