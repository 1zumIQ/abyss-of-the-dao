import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const architectureBaselineDistDir = (() => {
  const requested = process.env.DAOYUAN_ARCHITECTURE_BASELINE_NEXT_DIST_DIR?.trim();
  if (!requested) return undefined;
  const resolved = resolve(projectRoot, requested);
  const projectRelative = relative(projectRoot, resolved);
  if (
    !projectRelative
    || projectRelative === '..'
    || projectRelative.startsWith(`..${sep}`)
    || isAbsolute(projectRelative)
  ) {
    throw new Error('Architecture baseline distDir must stay inside the project root.');
  }
  const normalized = projectRelative.split(sep).join('/');
  if (!normalized.startsWith('.next/architecture-baseline-')) {
    throw new Error('Architecture baseline distDir must use the reserved .next prefix.');
  }
  return normalized;
})();
const markdownAcceptHeaderPattern = '.*[Tt][Ee][Xx][Tt]/[Mm][Aa][Rr][Kk][Dd][Oo][Ww][Nn].*';
const agentFriendlyEnabled = isAgentFriendlyEnabled(process.env);

function readAssetRemotePatterns(value) {
  const rawOrigin = value?.trim();
  if (!rawOrigin) return [];
  let origin;
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error('DAOYUAN_ASSET_ORIGIN must be a valid URL origin.');
  }
  const isLoopbackDevelopment = origin.protocol === 'http:'
    && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost');
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment) {
    throw new Error('DAOYUAN_ASSET_ORIGIN must use HTTPS outside loopback development.');
  }
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('DAOYUAN_ASSET_ORIGIN must be a bare origin.');
  }
  return [{
    protocol: origin.protocol.slice(0, -1),
    hostname: origin.hostname,
    port: origin.port,
    pathname: '/characters/images/v1/**',
    search: '',
  }];
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(architectureBaselineDistDir ? { distDir: architectureBaselineDistDir } : {}),
  allowedDevOrigins: ['127.0.0.1'],
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/catalog',
    '@daoyuan/catalog-data',
    '@daoyuan/monitoring',
    '@daoyuan/ui',
  ],
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  images: {
    dangerouslyAllowLocalIP: process.env.NODE_ENV === 'development',
    remotePatterns: readAssetRemotePatterns(process.env.DAOYUAN_ASSET_ORIGIN),
    formats: ['image/webp'],
    qualities: [75],
  },
  async rewrites() {
    const markdownAcceptHeader = {
      type: 'header',
      key: 'accept',
      value: markdownAcceptHeaderPattern,
    };

    return {
      beforeFiles: [
        ...(agentFriendlyEnabled ? [
          {
            source: '/:version/characters/:name',
            has: [markdownAcceptHeader],
            destination: '/md/negotiated/:version/characters/:name',
          },
          {
            source: '/:version/lore/:category/:entry',
            has: [markdownAcceptHeader],
            destination: '/md/negotiated/:version/lore/:category/:entry',
          },
        ] : []),
      ],
    };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{ key: 'X-Daoyuan-Zone', value: 'wiki' }],
      },
      {
        source: '/applause-character-registry.json',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Cache-Control',
            value: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
        ],
      },
      {
        source: '/embed/applause',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: 'frame-ancestors *',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
