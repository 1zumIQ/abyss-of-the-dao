import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withWorkflow } from 'workflow/next';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const generatedWorkflowRoutes = resolve(
  projectRoot,
  'src/app/.well-known/workflow',
);
const workflowEnabled = process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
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
const publicPagesIndexable = process.env.VERCEL_ENV === 'production'
  && publicOrigin !== null;
const allowedOrigins = [
  '127.0.0.1:3000',
  'preview.daoyuan.mayuworld.com',
  'daoyuan.mayuworld.com',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix: '/workshop-static',
  allowedDevOrigins: ['127.0.0.1'],
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/catalog',
    '@daoyuan/catalog-data',
    '@daoyuan/schema',
    '@daoyuan/ui',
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
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Daoyuan-Zone', value: 'workshop' },
        ...(!publicPagesIndexable
          ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }]
          : []),
      ],
    }];
  },
};

const withEnabledWorkflow = workflowEnabled ? withWorkflow(nextConfig) : null;

export default async function workshopConfig(phase, context) {
  if (withEnabledWorkflow) return withEnabledWorkflow(phase, context);

  if (
    phase === 'phase-development-server'
    || phase === 'phase-production-build'
  ) {
    // Workflow SDK materializes source routes. Remove a cached enabled-build
    // output before a disabled build so the upstream remains fail closed.
    rmSync(generatedWorkflowRoutes, { recursive: true, force: true });
  }
  return nextConfig;
}
