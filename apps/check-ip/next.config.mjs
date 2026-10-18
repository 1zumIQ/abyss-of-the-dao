import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['127.0.0.1'],
  outputFileTracingRoot: monorepoRoot,
  poweredByHeader: false,
  typedRoutes: true,
  turbopack: {
    root: monorepoRoot,
  },
};

export default nextConfig;
