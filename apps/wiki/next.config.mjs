import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createPublicMetadataDiscoveryHeaderRules,
} from '#publishing/public-discovery-cache';
import * as z from 'zod';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
z.literal('cloudflare').parse(process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER);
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
/** An HTTP development server on this machine; `[::1]` is not one of the accepted hosts. */
function isLoopbackDevelopment(url) {
  return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
}

function isBareOrigin(url) {
  return url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
}

function readAssetRemotePatterns(value, variable) {
  const rawOrigin = value?.trim();
  if (!rawOrigin) return [];
  let origin;
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error(`${variable} must be a valid URL origin.`);
  }
  if (origin.protocol !== 'https:' && !isLoopbackDevelopment(origin)) {
    throw new Error(`${variable} must use HTTPS outside loopback development.`);
  }
  if (!isBareOrigin(origin)) {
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

function parseLoopbackZoneOrigin(value) {
  let origin;
  try {
    origin = new URL(value);
  } catch {
    return undefined;
  }
  return isLoopbackDevelopment(origin) && isBareOrigin(origin) ? origin.origin : undefined;
}

const assetRemotePatterns = readAssetRemotePatterns(
  process.env.DAOYUAN_ASSET_ORIGIN,
  'DAOYUAN_ASSET_ORIGIN',
);
// Cloudflare composes the Workshop zone only in loopback development: the
// production worker never sees /workshop (edge route patterns route it to
// the Workshop worker), so a non-loopback origin is never registered. The
// Scripts zone composes the same way through its CF zone proxy, not rewrites.
function readCloudflareZoneOrigin({ enabledVariable, originVariable }) {
  if (process.env[enabledVariable] !== 'true') return undefined;
  return parseLoopbackZoneOrigin(process.env[originVariable]?.trim());
}

const workshopOrigin = readCloudflareZoneOrigin({
  enabledVariable: 'DAOYUAN_WORKSHOP_ZONE_ENABLED',
  originVariable: 'WORKSHOP_ZONE_ORIGIN',
});

const ogOrigin = parseLoopbackZoneOrigin(process.env.OG_ZONE_ORIGIN?.trim());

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
    defineServer: { 'process.env.NEXT_PUBLIC_DAOYUAN_APP_ENTRANCE_CSS': appEntranceCss },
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
    // imports no TypeScript; zone-rewrites-build-config.test.ts checks them.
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
        // The OG Worker's path, which its own route claims on the edge.
        ...(ogOrigin ? [
          { source: '/api/og', destination: `${ogOrigin}/api/og` },
          { source: '/api/og/:path+', destination: `${ogOrigin}/api/og/:path+` },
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
      ...createPublicMetadataDiscoveryHeaderRules(),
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
};

export default nextConfig;
