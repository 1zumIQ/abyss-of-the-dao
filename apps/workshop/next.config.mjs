import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { z } from 'zod';

import { readRegistryBuildTrustRoot } from './registry-build-trust-root.mjs';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
// Cloudflare is Workshop's only platform; keep the explicit selection fail-closed.
z.literal('cloudflare').parse(process.env.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER);
const appEntranceCss = transformSync(`@layer app-entrance {${[
  '@daoyuan/ui/tokens.css',
  '@daoyuan/ui/app-entrance.css',
].map((specifier) => readFileSync(new URL(import.meta.resolve(specifier)), 'utf8')).join('\n')}}`, {
  loader: 'css',
  minify: true,
}).code;
const runtimeEnvironment = process.env.DAOYUAN_ENVIRONMENT;

const registryBuildTrustRoot = readRegistryBuildTrustRoot();
const registryAssetRemotePatterns = registryBuildTrustRoot.contentBaseUrl === ''
  ? []
  : [
      // Release-keyed images of earlier releases and package-shared images.
      new URL(
        'packages/*/releases/*/assets/*.webp',
        registryBuildTrustRoot.contentBaseUrl,
      ),
      new URL(
        'packages/*/assets/*.webp',
        registryBuildTrustRoot.contentBaseUrl,
      ),
    ];
const configuredPublicOrigin = process.env.PUBLIC_SITE_ORIGIN;
const publicOrigin = (() => {
  if (
    !configuredPublicOrigin
    || configuredPublicOrigin !== configuredPublicOrigin.trim()
  ) return null;
  try {
    const value = new URL(configuredPublicOrigin);
    return value.protocol === 'https:'
      && value.origin === configuredPublicOrigin
      && value.username.length === 0
      && value.password.length === 0
      ? value.origin
      : null;
  } catch {
    return null;
  }
})();
const publicPagesIndexable = runtimeEnvironment === 'production'
  && publicOrigin !== null;
const WORKSHOP_DEVELOPMENT_BASE_PORT = 3001;
const MAXIMUM_TCP_PORT = 65_535;
const workshopDevelopmentPort = (() => {
  const raw = process.env.DAOYUAN_DEV_PORT_OFFSET;
  const offset = raw === undefined || raw === '' ? 0 : Number(raw);
  if (
    !Number.isInteger(offset)
    || offset < 0
    || WORKSHOP_DEVELOPMENT_BASE_PORT + offset > MAXIMUM_TCP_PORT
  ) {
    return WORKSHOP_DEVELOPMENT_BASE_PORT;
  }
  return WORKSHOP_DEVELOPMENT_BASE_PORT + offset;
})();
const allowedOrigins = [
  ...new Set([
    '127.0.0.1:3000',
    `127.0.0.1:${workshopDevelopmentPort}`,
    ...(runtimeEnvironment === 'preview' && publicOrigin ? [new URL(publicOrigin).host] : []),
    'daoyuan.mayuworld.com',
  ]),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix: '/workshop-static',
  allowedDevOrigins: ['127.0.0.1'],
  // Keep metadata in <head>: vinext's streamed body metadata outlives client navigation.
  htmlLimitedBots: /.*/,
  images: {
    path: '/workshop-static/_next/image',
    qualities: [75],
    remotePatterns: registryAssetRemotePatterns,
  },
  compiler: {
    // Only the entrance styles precede the cacheable application stylesheet.
    defineServer: { 'process.env.DAOYUAN_APP_ENTRANCE_CSS': appEntranceCss },
    // Inline the Registry trust material through `compiler.define` for every
    // module, including Worker chunks. The Vite pipeline inlines the same
    // values via a transform plugin; both read `readRegistryBuildTrustRoot`.
    define: {
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_ENVIRONMENT':
        runtimeEnvironment ?? 'unknown',
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY':
        registryBuildTrustRoot.publicKeyRegistryJson,
      'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL':
        registryBuildTrustRoot.contentBaseUrl,
    },
  },
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/card-data',
    '@daoyuan/content',
    '@daoyuan/data',
    '@daoyuan/domain',
    '@daoyuan/monitoring',
    '@daoyuan/notifications',
    '@daoyuan/rules',
    '@daoyuan/schema',
    '@daoyuan/ui',
    '@daoyuan/webmcp',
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
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Daoyuan-Zone', value: 'workshop' },
          ...(!publicPagesIndexable
            ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }]
            : []),
        ],
      },
      {
        source: '/workshop/embed/:path*',
        headers: [
          // CSP's wildcard does not include the iOS/macOS Tauri custom scheme.
          { key: 'Content-Security-Policy', value: 'frame-ancestors * tauri://localhost' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
      ...['/workshop/authoring-guide.md', '/workshop/mvu-fields.md'].map((source) => ({
        source,
        headers: [
          { key: 'Content-Type', value: 'text/markdown; charset=utf-8' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'CDN-Cache-Control', value: 'no-store' },
        ],
      })),
      {
        source: '/workshop/admin/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default nextConfig;
