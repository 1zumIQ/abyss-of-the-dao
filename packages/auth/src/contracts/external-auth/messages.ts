import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

export const EXTERNAL_AUTH_SCHEMA_VERSION = 2 as const;
export const EXTERNAL_AUTH_HOST_SOURCE = 'daoyuan-auth-host' as const;
export const EXTERNAL_AUTH_FRAME_SOURCE = 'daoyuan-auth-frame' as const;

export const externalAuthBridgeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/u);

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

export type ExternalAuthHostCapability = z.infer<typeof externalAuthHostCapabilityDataSchema>;
export type ExternalAuthCapabilityRequest = z.infer<typeof externalAuthCapabilityRequestDataSchema>;
export type ExternalAuthOpenRequest = z.infer<typeof externalAuthOpenRequestDataSchema>;
export type ExternalAuthOpenFailure = z.infer<typeof externalAuthOpenFailureDataSchema>;

/** Host-owned navigation port shared by embedded DaoYuan surfaces. */
export interface ExternalAuthNavigator {
  openExternalAuth(href: string): void;
}

export function decodedData<T>(decoded: { success: true; data: { data: T } } | { success: false }): T | null {
  return decoded.success ? decoded.data.data : null;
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
