import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { daoyuanWikiLegalVersionSchema } from './legal';

export const EXTERNAL_AUTH_SCHEMA_VERSION = 2 as const;
export const EXTERNAL_AUTH_HOST_SOURCE = 'daoyuan-auth-host' as const;
export const EXTERNAL_AUTH_FRAME_SOURCE = 'daoyuan-auth-frame' as const;

export const externalAuthAttemptIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);
export const externalAuthPollSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43,86}$/u);
export const externalAuthBridgeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/u);

const EXTERNAL_AUTH_RETURN_TO_BASE = 'https://daoyuan.invalid';

export const externalAuthEmbedReturnToSchema = z.string()
  .min(1)
  .max(2_048)
  .refine((value) => {
    if (
      !value.startsWith('/')
      || value.startsWith('//')
      || value.includes('\\')
    ) return false;
    try {
      const url = new URL(value, EXTERNAL_AUTH_RETURN_TO_BASE);
      const allowedPath = url.pathname.startsWith('/embed/')
        || url.pathname === '/workshop'
        || url.pathname.startsWith('/workshop/');
      return allowedPath
        && url.origin === EXTERNAL_AUTH_RETURN_TO_BASE
        && `${url.pathname}${url.search}${url.hash}` === value;
    } catch {
      return false;
    }
  }, { message: 'Expected a canonical external-auth return path' });

const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

const externalAuthAttemptCreateRequestDataSchema = z.strictObject({
  returnTo: externalAuthEmbedReturnToSchema,
  legalVersion: daoyuanWikiLegalVersionSchema,
});
const externalAuthAttemptCreateResponseDataSchema = z.strictObject({
  attemptId: externalAuthAttemptIdSchema,
  pollSecret: externalAuthPollSecretSchema,
  expiresAt: canonicalIsoTimestampSchema,
  startUrl: z.string().url().max(4_096),
});
const externalAuthAttemptResultRequestDataSchema = z.strictObject({
  attemptId: externalAuthAttemptIdSchema,
  pollSecret: externalAuthPollSecretSchema,
});
const externalAuthAttemptResultResponseDataSchema = z.strictObject({
  status: z.enum(['pending', 'succeeded', 'cancelled', 'failed']),
});

const externalAuthHostCapabilityDataSchema = z.strictObject({
  source: z.literal(EXTERNAL_AUTH_HOST_SOURCE),
  type: z.literal('external-auth-capability'),
  bridgeId: externalAuthBridgeIdSchema,
});
const externalAuthCapabilityRequestDataSchema = z.object({
  source: z.literal(EXTERNAL_AUTH_FRAME_SOURCE),
  type: z.literal('request-external-auth-capability'),
});
const externalAuthOpenRequestDataSchema = z.strictObject({
  source: z.literal(EXTERNAL_AUTH_FRAME_SOURCE),
  type: z.literal('open-external-auth'),
  bridgeId: externalAuthBridgeIdSchema,
  href: z.string().url().max(4_096),
});

const externalAuthAttemptCreateRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthAttemptCreateRequestDataSchema,
});
export const externalAuthAttemptCreateResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthAttemptCreateResponseDataSchema,
});
const externalAuthAttemptResultRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthAttemptResultRequestDataSchema,
});
export const externalAuthAttemptResultResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthAttemptResultResponseDataSchema,
});
const externalAuthHostCapabilityCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthHostCapabilityDataSchema,
});
const externalAuthCapabilityRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthCapabilityRequestDataSchema,
});
/**
 * Host reply when its opener threw for an allowed external Auth URL. An
 * independent additive message: older frames ignore it and keep their bounded
 * timeout. A host never sends it for an opener that returned normally.
 */
const externalAuthOpenFailureDataSchema = z.strictObject({
  source: z.literal(EXTERNAL_AUTH_HOST_SOURCE),
  type: z.literal('external-auth-open-failed'),
  bridgeId: externalAuthBridgeIdSchema,
});
const externalAuthOpenFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthOpenFailureDataSchema,
});
const externalAuthOpenRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: EXTERNAL_AUTH_SCHEMA_VERSION,
  dataSchema: externalAuthOpenRequestDataSchema,
});

export type ExternalAuthAttemptCreateRequest = z.infer<
  typeof externalAuthAttemptCreateRequestDataSchema
>;
export type ExternalAuthAttemptCreateResponse = z.infer<
  typeof externalAuthAttemptCreateResponseDataSchema
>;
export type ExternalAuthAttemptResultRequest = z.infer<
  typeof externalAuthAttemptResultRequestDataSchema
>;
export type ExternalAuthAttemptResultResponse = z.infer<
  typeof externalAuthAttemptResultResponseDataSchema
>;
export type ExternalAuthHostCapability = z.infer<typeof externalAuthHostCapabilityDataSchema>;
export type ExternalAuthCapabilityRequest = z.infer<typeof externalAuthCapabilityRequestDataSchema>;
export type ExternalAuthOpenRequest = z.infer<typeof externalAuthOpenRequestDataSchema>;
export type ExternalAuthOpenFailure = z.infer<typeof externalAuthOpenFailureDataSchema>;

/** Host-owned navigation port shared by embedded DaoYuan surfaces. */
export interface ExternalAuthNavigator {
  openExternalAuth(href: string): void;
}

export function isExternalAuthAttemptId(value: unknown): value is string {
  return externalAuthAttemptIdSchema.safeParse(value).success;
}

export function isExternalAuthEmbedReturnTo(value: unknown): value is string {
  return externalAuthEmbedReturnToSchema.safeParse(value).success;
}

function decodedData<T>(decoded: { success: true; data: { data: T } } | { success: false }): T | null {
  return decoded.success ? decoded.data.data : null;
}

export function encodeExternalAuthAttemptCreateRequest(value: ExternalAuthAttemptCreateRequest) {
  return externalAuthAttemptCreateRequestCodec.encode(value);
}

export function decodeExternalAuthAttemptCreateRequest(
  value: unknown,
): ExternalAuthAttemptCreateRequest | null {
  return decodedData(externalAuthAttemptCreateRequestCodec.safeDecode(value));
}

export function encodeExternalAuthAttemptCreateResponse(value: ExternalAuthAttemptCreateResponse) {
  return externalAuthAttemptCreateResponseCodec.encode(value);
}

export function decodeExternalAuthAttemptCreateResponse(
  value: unknown,
): ExternalAuthAttemptCreateResponse | null {
  return decodedData(externalAuthAttemptCreateResponseCodec.safeDecode(value));
}

export function encodeExternalAuthAttemptResultRequest(value: ExternalAuthAttemptResultRequest) {
  return externalAuthAttemptResultRequestCodec.encode(value);
}

export function decodeExternalAuthAttemptResultRequest(
  value: unknown,
): ExternalAuthAttemptResultRequest | null {
  return decodedData(externalAuthAttemptResultRequestCodec.safeDecode(value));
}

export function encodeExternalAuthAttemptResultResponse(value: ExternalAuthAttemptResultResponse) {
  return externalAuthAttemptResultResponseCodec.encode(value);
}

export function decodeExternalAuthAttemptResultResponse(
  value: unknown,
): ExternalAuthAttemptResultResponse | null {
  return decodedData(externalAuthAttemptResultResponseCodec.safeDecode(value));
}

export function encodeExternalAuthHostCapability(value: ExternalAuthHostCapability) {
  return externalAuthHostCapabilityCodec.encode(value);
}

export function decodeExternalAuthHostCapability(
  value: unknown,
): ExternalAuthHostCapability | null {
  return decodedData(externalAuthHostCapabilityCodec.safeDecode(value));
}

export function encodeExternalAuthCapabilityRequest(value: ExternalAuthCapabilityRequest) {
  return externalAuthCapabilityRequestCodec.encode(value);
}

export function decodeExternalAuthCapabilityRequest(
  value: unknown,
): ExternalAuthCapabilityRequest | null {
  return decodedData(externalAuthCapabilityRequestCodec.safeDecode(value));
}

export function encodeExternalAuthOpenRequest(value: ExternalAuthOpenRequest) {
  return externalAuthOpenRequestCodec.encode(value);
}

export function decodeExternalAuthOpenRequest(value: unknown): ExternalAuthOpenRequest | null {
  return decodedData(externalAuthOpenRequestCodec.safeDecode(value));
}

export function encodeExternalAuthOpenFailure(value: ExternalAuthOpenFailure) {
  return externalAuthOpenFailureCodec.encode(value);
}

export function decodeExternalAuthOpenFailure(value: unknown): ExternalAuthOpenFailure | null {
  return decodedData(externalAuthOpenFailureCodec.safeDecode(value));
}
