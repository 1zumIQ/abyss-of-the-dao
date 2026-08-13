import { z } from 'zod';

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

/**
 * Build-inlined Workshop Registry trust material shared by the Next and Vite
 * build pipelines. Next production builds inline both values through
 * `compiler.define`; the Vite dev pipeline inlines them with a transform
 * plugin, because Worker scripts do not receive Next's client `process.env`
 * shim.
 */
export function readRegistryBuildTrustRoot() {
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

  const platformProvider = z.enum(['cloudflare', 'vercel']).parse(
    process.env.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER,
  );
  const runtimeEnvironmentVariable = platformProvider === 'cloudflare'
    ? 'DAOYUAN_ENVIRONMENT'
    : 'VERCEL_ENV';
  const runtimeEnvironment = process.env[runtimeEnvironmentVariable];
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
