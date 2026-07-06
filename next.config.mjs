import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const markdownAcceptHeaderPattern = '.*[Tt][Ee][Xx][Tt]/[Mm][Aa][Rr][Kk][Dd][Oo][Ww][Nn].*';

/** @type {import('next').NextConfig} */
const nextConfig = {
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
      ],
    };
  },
  async headers() {
    return [
      {
        source: '/widgets/:path*',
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
        source: '/widgets/term-index/latest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/widgets/term-index/:version(v\\d+).json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/widgets/daoyuan-term-widget.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/widgets/daoyuan-term-widget.runtime.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/widgets/fixture.html',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store',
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
            { path: /^src\/assets\/icon-192\.png$/ },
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
