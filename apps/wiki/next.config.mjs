import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createPublicMetadataDiscoveryHeaderRules,
} from '#publishing/public-discovery-cache';
import { z } from 'zod';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const platformProvider = z.enum(['cloudflare', 'vercel']).parse(
  process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER,
);
const appEntranceCss = transformSync(`@layer app-entrance {${[
  '@daoyuan/ui/tokens.css',
  '@daoyuan/ui/app-entrance.css',
].map((specifier) => readFileSync(new URL(import.meta.resolve(specifier)), 'utf8')).join('\n')}}`, {
  loader: 'css',
  minify: true,
}).code;
isAgentFriendlyEnabled(process.env);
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
// Scripts zone composes the same way through its CF zone proxy, not rewrites.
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
  // Keep metadata in <head>: vinext's streamed body metadata outlives client navigation.
  htmlLimitedBots: /.*/,
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/content',
    '@daoyuan/data',
    '@daoyuan/monitoring',
    '@daoyuan/notifications',
    '@daoyuan/ui',
    '@daoyuan/webmcp',
  ],
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  compiler: {
    // Only the entrance styles precede the cacheable application stylesheet.
    defineServer: { 'process.env.DAOYUAN_APP_ENTRANCE_CSS': appEntranceCss },
    define: {
      'process.env.NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT': process.env.DAOYUAN_ENVIRONMENT ?? 'unknown',
    },
  },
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
    // The zone prefixes of `@daoyuan/content/zones`, literal because this file
    // imports no TypeScript; zone-rewrites-build-config.test.ts checks the
    // Workshop ones. Scripts rewrites exist only for the Vercel provider.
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
      ],
    };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{ key: 'X-Daoyuan-Zone', value: 'wiki' }],
      },
      ...createPublicMetadataDiscoveryHeaderRules(platformProvider),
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
            // CSP's wildcard does not include the iOS/macOS Tauri custom scheme.
            value: 'frame-ancestors * tauri://localhost',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
        ],
      },
    ];
  },
  ...(platformProvider === 'vercel' ? {
    webpack(config) {
      if (process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST) {
        config.resolve.alias['@/features/modal/assets/generated/manifest'] = resolve(projectRoot, process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST);
      }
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
        ...(process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST ? {
          '@/features/modal/assets/generated/manifest': process.env.DAOYUAN_WIKI_FIXTURE_MANIFEST,
        } : {}),
        'tw-animate-css': './node_modules/tw-animate-css/dist/tw-animate.css',
      },
      root: monorepoRoot,
    },
  } : {}),
};

export default nextConfig;
