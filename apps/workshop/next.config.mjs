import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(projectRoot, '../..');
const platformProvider = z.enum(['cloudflare', 'vercel']).parse(
  process.env.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER,
);
const runtimeEnvironmentVariable = platformProvider === 'cloudflare'
  ? 'DAOYUAN_ENVIRONMENT'
  : 'VERCEL_ENV';
const runtimeEnvironment = process.env[runtimeEnvironmentVariable];
const buildPublicKeyRegistrySchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    trustDomain: z.enum(['production', 'preview']),
    keys: z.record(
      z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u),
      z.strictObject({
        algorithm: z.literal('Ed25519'),
        format: z.literal('raw'),
        encoding: z.literal('base64url'),
        value: z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u),
      }),
    ).superRefine((keys, context) => {
      const entries = Object.entries(keys);
      if (entries.length === 0 || entries.length > 32) {
        context.addIssue({
          code: 'custom',
          message: 'Expected between 1 and 32 trusted public keys',
        });
      }
      const keyMaterials = entries.map(([, key]) => key.value);
      if (new Set(keyMaterials).size !== keyMaterials.length) {
        context.addIssue({
          code: 'custom',
          message: 'Trusted public key material must be unique',
        });
      }
    }),
  }),
});

function readCanonicalHttpsOrigin(raw) {
  if (typeof raw !== 'string' || raw !== raw.trim()) return null;
  try {
    const value = new URL(raw);
    return value.protocol === 'https:'
      && value.origin === raw
      && value.username.length === 0
      && value.password.length === 0
      ? value.origin
      : null;
  } catch {
    return null;
  }
}

function readRegistryBuildTrustRoot() {
  const workshopZoneEnabled =
    process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
  const serializedRegistry =
    process.env.DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY || undefined;
  const serializedPublicOrigin =
    process.env.DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN || undefined;
  if (
    !workshopZoneEnabled
    &&
    serializedRegistry === undefined
    && serializedPublicOrigin === undefined
  ) {
    return Object.freeze({ publicKeyRegistryJson: '', contentBaseUrl: '' });
  }

  const deployment = z.enum(['production', 'preview', 'development']).optional()
    .safeParse(runtimeEnvironment);
  const expectedTrustDomain = deployment.success
    && deployment.data === 'production'
    ? 'production'
    : 'preview';
  const publicOrigin = readCanonicalHttpsOrigin(
    serializedPublicOrigin,
  );
  let parsedPublicKeyRegistry;
  try {
    parsedPublicKeyRegistry = buildPublicKeyRegistrySchema.safeParse(JSON.parse(
      serializedRegistry ?? '',
    ));
  } catch {
    parsedPublicKeyRegistry = { success: false };
  }

  if (
    !deployment.success
    || publicOrigin === null
    || !parsedPublicKeyRegistry.success
    || parsedPublicKeyRegistry.data.data.trustDomain !== expectedTrustDomain
  ) {
    throw new Error('Workshop Registry build trust root is invalid');
  }

  return Object.freeze({
    publicKeyRegistryJson: JSON.stringify(parsedPublicKeyRegistry.data),
    contentBaseUrl: `${publicOrigin}/`,
  });
}

const registryBuildTrustRoot = readRegistryBuildTrustRoot();
const registryAssetRemotePatterns = registryBuildTrustRoot.contentBaseUrl === ''
  ? []
  : [
      new URL(
        'packages/*/releases/*/assets/*.webp',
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
const allowedOrigins = [
  '127.0.0.1:3000',
  'preview.daoyuan.mayuworld.com',
  'daoyuan.mayuworld.com',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  assetPrefix: '/workshop-static',
  allowedDevOrigins: ['127.0.0.1'],
  images: {
    path: '/workshop-static/_next/image',
    qualities: [75],
    remotePatterns: registryAssetRemotePatterns,
  },
  env: {
    NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY:
      registryBuildTrustRoot.publicKeyRegistryJson,
    NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL:
      registryBuildTrustRoot.contentBaseUrl,
  },
  typedRoutes: true,
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    '@daoyuan/auth',
    '@daoyuan/catalog',
    '@daoyuan/catalog-data',
    '@daoyuan/monitoring',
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
        source: '/workshop/admin/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

const workshopConfig = platformProvider === 'vercel'
  ? (await import('workflow/next')).withWorkflow(nextConfig)
  : nextConfig;

export default workshopConfig;
