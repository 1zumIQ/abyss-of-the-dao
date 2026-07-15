import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import agentFriendlyPolicy from '#publishing/agent-friendly';

const projectRoot = dirname(fileURLToPath(import.meta.url));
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

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(architectureBaselineDistDir ? { distDir: architectureBaselineDistDir } : {}),
  allowedDevOrigins: ['127.0.0.1'],
  typedRoutes: true,
  typescript: {
    tsconfigPath: './tsconfig.next.json',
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
      {
        source: '/scripts/:path*',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Access-Control-Allow-Methods',
            value: 'GET, HEAD, OPTIONS',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
        ],
      },
      {
        source: '/scripts/:channel(prod|preview)/latest/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/scripts/:channel(prod|preview)/releases/:releaseId/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/scripts/fixture.html',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow, noarchive',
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
            { path: /^src\/modules\/catalog\/publishing\/server\/assets\/icon-192\.png$/ },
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
    // The parent checkout has its own lockfile, so pin Turbopack to this worktree.
    resolveAlias: {
      // Turbopack does not resolve this package's style-only export from CSS.
      'tw-animate-css': './node_modules/tw-animate-css/dist/tw-animate.css',
    },
    root: projectRoot,
  },
};

export default nextConfig;
