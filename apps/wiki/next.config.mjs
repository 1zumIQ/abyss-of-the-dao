import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import agentFriendlyPolicy from '#publishing/agent-friendly';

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
const agentFriendlyEnabled = agentFriendlyPolicy.isAgentFriendlyEnabled(process.env);

function readZoneOrigin({ enabledVariable, originVariable, zone }) {
  if (process.env[enabledVariable] !== 'true') return undefined;
  const rawOrigin = process.env[originVariable]?.trim();
  if (!rawOrigin) throw new Error(`${zone} zone requires ${originVariable} when enabled.`);

  let origin;
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error(`${zone} zone has an invalid ${originVariable}.`);
  }
  const isLoopbackDevelopment = origin.protocol === 'http:'
    && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost');
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment) {
    throw new Error(`${zone} zone origin must use HTTPS outside loopback development.`);
  }
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error(`${zone} zone origin must be a bare origin.`);
  }
  return origin.origin;
}

const workshopOrigin = readZoneOrigin({
  enabledVariable: 'DAOYUAN_WORKSHOP_ZONE_ENABLED',
  originVariable: 'WORKSHOP_ZONE_ORIGIN',
  zone: 'Workshop',
});
const scriptsOrigin = readZoneOrigin({
  enabledVariable: 'DAOYUAN_SCRIPTS_ZONE_ENABLED',
  originVariable: 'SCRIPTS_ZONE_ORIGIN',
  zone: 'Scripts',
});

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
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.daoyuan.mayuworld.com',
        port: '',
        pathname: '/characters/images/v1/**',
        search: '',
      },
    ],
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
        ...(workshopOrigin ? [
          { source: '/workshop', destination: `${workshopOrigin}/workshop` },
          { source: '/workshop/:path+', destination: `${workshopOrigin}/workshop/:path+` },
          { source: '/workshop-static/:path+', destination: `${workshopOrigin}/workshop-static/:path+` },
        ] : []),
        ...(scriptsOrigin ? [
          { source: '/scripts/:path*', destination: `${scriptsOrigin}/scripts/:path*` },
          { source: '/scripts-static/:path+', destination: `${scriptsOrigin}/scripts-static/:path+` },
        ] : []),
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
  webpack(config) {
    config.module.rules.push({
      test: /\.png$/i,
      resourceQuery: /inline/,
      type: 'asset/inline',
    });
    config.module.rules.push({
      test: /\.woff$/i,
      resourceQuery: /inline/,
      type: 'asset/inline',
    });

    return config;
  },
  turbopack: {
    rules: {
      '*': {
        condition: {
          all: [
            { not: 'foreign' },
            { path: /^apps\/wiki\/src\/modules\/catalog\/publishing\/server\/assets\/icon-192\.png$/ },
            { query: /[?&]inline(?=&|$)/ },
          ],
        },
        type: 'bytes',
      },
      '*.woff': {
        condition: {
          query: /[?&]inline(?=&|$)/,
        },
        type: 'bytes',
      },
    },
    resolveAlias: {
      // Turbopack does not resolve this package's style-only export from CSS.
      'tw-animate-css': './node_modules/tw-animate-css/dist/tw-animate.css',
    },
    root: monorepoRoot,
  },
};

export default nextConfig;
