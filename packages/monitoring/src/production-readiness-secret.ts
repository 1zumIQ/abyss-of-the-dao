import { canonicalBase64UrlBytesSchema } from '@daoyuan/schema/base64';

/**
 * The Production readiness Bearer secret: 32 random bytes in canonical
 * Base64URL. Readiness routes accept it at runtime; deploy tooling checks it
 * before upload.
 */
export const productionReadinessSecretSchema = canonicalBase64UrlBytesSchema(
  32,
  'Expected a canonical Base64URL encoding of 32 random bytes',
);
