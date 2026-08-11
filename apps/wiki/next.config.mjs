import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { z } from 'zod';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const platformProvider = z.enum(['cloudflare', 'vercel']).parse(
  process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER,
);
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

function readAssetRemotePatterns(value, variable, required) {
  const rawOrigin = value?.trim();
  if (!rawOrigin) {
    if (required) throw new Error(`${variable} is required by the Vercel Wiki provider.`);
    return [];
  }
  let origin;
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error(`${variable} must be a valid URL origin.`);
  }
  const isLoopbackDevelopment = origin.protocol === 'http:'
    && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost');
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment) {
    throw new Error(`${variable} must use HTTPS outside loopback development.`);
  }
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error(`${variable} must be a bare origin.`);
  }
  return [{
    protocol: origin.protocol.slice(0, -1),
    hostname: origin.hostname,
    port: origin.port,
    pathname: '/characters/images/v1/**',
    search: '',
  }];
}

function parseBareZoneOrigin(value, allowHttps) {
  let origin;
  try {
    origin = new URL(value);
  } catch {
    return undefined;
  }
  const isLoopbackDevelopment = origin.protocol === 'http:'
    && (origin.hostname === '127.0.0.1' || origin.hostname === 'localhost');
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment) return undefined;
  if (!allowHttps && origin.protocol !== 'http:') return undefined;
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    return undefined;
  }
  return origin.origin;
}

function readZoneOrigin({ enabledVariable, originVariable, zone }) {
  if (process.env[enabledVariable] !== 'true') return undefined;
  const rawOrigin = process.env[originVariable]?.trim();
  if (!rawOrigin) {
    throw new Error(`${zone} zone requires ${originVariable} when enabled.`);
  }
  const origin = parseBareZoneOrigin(rawOrigin, true);
  if (!origin) {
    throw new Error(
      `${zone} zone origin must be a bare HTTPS origin or loopback HTTP origin.`,
    );
  }
  return origin;
}

const assetOriginVariable = platformProvider === 'cloudflare'
  ? 'DAOYUAN_ASSET_ORIGIN'
  : 'NEXT_PUBLIC_ASSET_CDN_BASE_URL';
const assetRemotePatterns = readAssetRemotePatterns(
  process.env[assetOriginVariable],
  assetOriginVariable,
  platformProvider === 'vercel',
);
// Cloudflare composes the Workshop zone only in loopback development: the
// production worker never sees /workshop (edge route patterns route it to
// the Workshop worker), so a non-loopback origin is never registered. The
// Scripts zone keeps its CF proxy.ts mechanism, not rewrites.
function readCloudflareZoneOrigin({ enabledVariable, originVariable }) {
  if (process.env[enabledVariable] !== 'true') return undefined;
  return parseBareZoneOrigin(process.env[originVariable]?.trim(), false);
}

const workshopOrigin = platformProvider === 'vercel'
  ? readZoneOrigin({
    enabledVariable: 'DAOYUAN_WORKSHOP_ZONE_ENABLED',
    originVariable: 'WORKSHOP_ZONE_ORIGIN',
    zone: 'Workshop',
  })
  : readCloudflareZoneOrigin({
    enabledVariable: 'DAOYUAN_WORKSHOP_ZONE_ENABLED',
    originVariable: 'WORKSHOP_ZONE_ORIGIN',
  });
const scriptsOrigin = platformProvider === 'vercel'
  ? readZoneOrigin({
    enabledVariable: 'DAOYUAN_SCRIPTS_ZONE_ENABLED',
    originVariable: 'SCRIPTS_ZONE_ORIGIN',
    zone: 'Scripts',
  })
  : undefined;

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
  experimental: {
    staleTimes: {
      dynamic: 30,
    },
  },
  images: {
    dangerouslyAllowLocalIP: process.env.NODE_ENV === 'development',
    remotePatterns: assetRemotePatterns,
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
          {
            source: '/workshop-static/:path+',
            destination: `${workshopOrigin}/workshop-static/:path+`,
          },
        ] : []),
        ...(scriptsOrigin ? [
          { source: '/scripts/:path*', destination: `${scriptsOrigin}/scripts/:path*` },
          {
            source: '/scripts-static/:path+',
            destination: `${scriptsOrigin}/scripts-static/:path+`,
          },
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
        source: '/_daoyuan/catalog-modal/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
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
      // Content negotiation varies on Accept. The Vercel provider appends
      // the same header through vercel.json routes instead.
      ...(platformProvider === 'cloudflare' ? [
        {
          source: '/:version(v[0-9]+)/characters/:name',
          headers: [{ key: 'Vary', value: 'Accept' }],
        },
        {
          source: '/:version(v[0-9]+)/lore/:category/:entry',
          headers: [{ key: 'Vary', value: 'Accept' }],
        },
      ] : []),
    ];
  },
  ...(platformProvider === 'vercel' ? {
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
              {
                path: /^apps\/wiki\/src\/modules\/catalog\/publishing\/server\/assets\/icon-192\.png$/,
              },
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
        'tw-animate-css': './node_modules/tw-animate-css/dist/tw-animate.css',
      },
      root: monorepoRoot,
    },
  } : {}),
};

export default nextConfig;
