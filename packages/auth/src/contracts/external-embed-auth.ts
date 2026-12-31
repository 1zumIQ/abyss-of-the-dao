import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { canonicalIsoTimestampSchema } from '@daoyuan/schema/text';
import * as z from 'zod';
import { externalAuthAttemptIdSchema } from './external-auth/attempt-start';
import { EXTERNAL_AUTH_SCHEMA_VERSION, decodedData } from './external-auth/messages';
import { externalAuthEmbedReturnToSchema } from './external-auth/return-path';
import { daoyuanWikiLegalVersionSchema } from './legal';

export const externalAuthPollSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43,86}$/u);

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
