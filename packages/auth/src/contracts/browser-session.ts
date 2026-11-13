import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const AUTH_BROWSER_SCHEMA_VERSION = 2 as const;

export const AUTH_SESSION_CHANNEL_NAME = 'daoyuan:auth';
export const LEGACY_AUTH_SESSION_CHANNEL_NAME = 'daoyuan:auth:v1';

export const authSessionKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

const authProfileSchema = z.object({
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.literal('/api/auth/discord/avatar').nullable(),
});

const authSessionUnauthenticatedReasonSchema = z.enum([
  'cookie-missing',
  'session-invalid',
  'unknown',
]);

// One schema in both unions: the codec does not re-validate an authenticated current response.
const authenticatedSessionResponseDataSchema = z.object({
  authenticated: z.literal(true),
  profile: authProfileSchema,
  sessionKey: authSessionKeySchema,
  expiresAt: canonicalIsoTimestampSchema,
});
const authSessionResponseDataSchema = z.discriminatedUnion('authenticated', [
  z.object({
    authenticated: z.literal(false),
    reason: authSessionUnauthenticatedReasonSchema,
  }),
  authenticatedSessionResponseDataSchema,
]);
const compatibleAuthSessionResponseDataSchema = z.discriminatedUnion('authenticated', [
  z.object({
    authenticated: z.literal(false),
    reason: authSessionUnauthenticatedReasonSchema.optional(),
  }),
  authenticatedSessionResponseDataSchema,
]);
const authSessionResponseEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  compatibleAuthSessionResponseDataSchema,
);
const authSessionResponsePersistedSchema = z.union([
  authSessionResponseEnvelopeSchema,
  createUnversionedLegacySchema(compatibleAuthSessionResponseDataSchema),
]);

type CompatibleAuthSessionResponse = z.infer<typeof compatibleAuthSessionResponseDataSchema>;

function normalizeAuthSessionResponse(
  response: CompatibleAuthSessionResponse,
): AuthSessionResponse {
  if (response.authenticated) return response;
  return { authenticated: false, reason: response.reason ?? 'unknown' };
}

export const authSessionResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authSessionResponseDataSchema,
  persistedSchema: authSessionResponsePersistedSchema,
  migrate: (persisted) => normalizeAuthSessionResponse(
    'schemaVersion' in persisted ? persisted.data : persisted,
  ),
});

const authSessionBroadcastDataSchema = z.object({
  type: z.literal('session-changed'),
});
const authSessionBroadcastEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  authSessionBroadcastDataSchema,
);
const legacyAuthSessionBroadcastSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.literal('session-changed'),
});
const authSessionBroadcastPersistedSchema = z.union([
  authSessionBroadcastEnvelopeSchema,
  legacyAuthSessionBroadcastSchema,
]);

const authSessionBroadcastCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authSessionBroadcastDataSchema,
  persistedSchema: authSessionBroadcastPersistedSchema,
  migrate: () => ({ type: 'session-changed' as const }),
});

export type AuthProfile = z.infer<typeof authProfileSchema>;
export type AuthSessionUnauthenticatedReason = z.infer<
  typeof authSessionUnauthenticatedReasonSchema
>;
export type AuthSessionResponse = z.infer<typeof authSessionResponseDataSchema>;
export type AuthSessionBroadcast = z.infer<typeof authSessionBroadcastDataSchema>;

export function encodeAuthSessionResponse(value: AuthSessionResponse) {
  return authSessionResponseCodec.encode(value);
}

export function decodeAuthSessionResponse(value: unknown): AuthSessionResponse | null {
  const decoded = authSessionResponseCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function isAuthSessionResponse(value: unknown): value is AuthSessionResponse {
  return authSessionResponseDataSchema.safeParse(value).success;
}

export function isAuthSessionKey(value: unknown): value is string {
  return authSessionKeySchema.safeParse(value).success;
}

export function encodeAuthSessionBroadcast() {
  return authSessionBroadcastCodec.encode({ type: 'session-changed' });
}

export function decodeAuthSessionBroadcast(value: unknown): AuthSessionBroadcast | null {
  const decoded = authSessionBroadcastCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}
