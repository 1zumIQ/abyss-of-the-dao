import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  authSessionResponseCodec,
} from '@daoyuan/auth/contracts';
import { z } from 'zod';

export const AUTH_RESULT_CHANNEL_NAME = 'daoyuan:auth-result-channel';
export const AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result';
export const AUTH_PENDING_REDIRECT_STORAGE_KEY = 'daoyuan:auth-pending-redirect';
export const AUTH_POPUP_MESSAGE_TYPE = 'daoyuan:discord-auth-result';

export const LEGACY_AUTH_RESULT_CHANNEL_NAME = 'daoyuan:auth-result-channel:v1';
export const LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result:v1';
export const LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY = 'daoyuan:auth-pending-redirect:v1';
export const LEGACY_AUTH_POPUP_MESSAGE_TYPE = 'daoyuan:discord-auth-result:v1';

export {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_SESSION_CHANNEL_NAME,
  LEGACY_AUTH_SESSION_CHANNEL_NAME,
  authSessionBroadcastCodec,
  authSessionKeySchema,
  authSessionResponseCodec,
  authSessionUnauthenticatedReasonSchema,
  decodeAuthSessionBroadcast,
  decodeAuthSessionResponse,
  encodeAuthSessionBroadcast,
  encodeAuthSessionResponse,
  isAuthSessionKey,
  isAuthSessionResponse,
  type AuthProfile,
  type AuthSessionBroadcast,
  type AuthSessionResponse,
  type AuthSessionUnauthenticatedReason,
} from '@daoyuan/auth/contracts';

const authSurfaceSchema = z.enum(['settings', 'prompt', 'embed']);
const authWindowModeSchema = z.enum(['popup', 'redirect']);
const authRequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

const authErrorCodeSchema = z.enum([
  'AUTH_UNAVAILABLE',
  'FORBIDDEN',
  'INVALID_REQUEST',
  'UNAUTHORIZED',
]);
const authErrorResponseDataSchema = z.object({ error: authErrorCodeSchema });
const authErrorResponseEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  authErrorResponseDataSchema,
);

export const authErrorResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authErrorResponseDataSchema,
  persistedSchema: authErrorResponseEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export const authHttpResponseSchema = z.union([
  authSessionResponseCodec.currentSchema,
  authErrorResponseCodec.currentSchema,
]);

const currentAuthResultMessageSchema = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal(AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(true),
    surface: authSurfaceSchema,
    grant: z.string().optional(),
  }),
  z.object({
    type: z.literal(AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(false),
    surface: authSurfaceSchema.optional(),
    error: z.enum(['cancelled', 'failed']),
  }),
]);
const legacyAuthResultMessageSchema = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal(LEGACY_AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(true),
    surface: authSurfaceSchema,
    grant: z.string().optional(),
  }),
  z.object({
    type: z.literal(LEGACY_AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(false),
    surface: authSurfaceSchema.optional(),
    error: z.enum(['cancelled', 'failed']),
  }),
]);
const authResultMessageEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  currentAuthResultMessageSchema,
);
const authResultMessagePersistedSchema = z.union([
  authResultMessageEnvelopeSchema,
  createUnversionedLegacySchema(z.union([
    currentAuthResultMessageSchema,
    legacyAuthResultMessageSchema,
  ])),
]);

type PersistedAuthResultMessage = z.infer<typeof authResultMessagePersistedSchema>;

function normalizeAuthResultMessage(persisted: PersistedAuthResultMessage): AuthResultMessage {
  const message = 'schemaVersion' in persisted ? persisted.data : persisted;
  if (message.ok) {
    return { ...message, type: AUTH_POPUP_MESSAGE_TYPE };
  }
  return { ...message, type: AUTH_POPUP_MESSAGE_TYPE };
}

export const authResultMessageCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: currentAuthResultMessageSchema,
  persistedSchema: authResultMessagePersistedSchema,
  migrate: normalizeAuthResultMessage,
});

const authResultChannelDataSchema = z.object({
  type: z.literal('auth-result'),
  requestId: authRequestIdSchema,
  message: currentAuthResultMessageSchema,
});
const authResultChannelEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  authResultChannelDataSchema,
);
const legacyAuthResultChannelSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.literal('auth-result'),
  requestId: authRequestIdSchema,
  message: z.union([legacyAuthResultMessageSchema, currentAuthResultMessageSchema]),
});
const authResultChannelPersistedSchema = z.union([
  authResultChannelEnvelopeSchema,
  legacyAuthResultChannelSchema,
]);

export const authResultChannelCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authResultChannelDataSchema,
  persistedSchema: authResultChannelPersistedSchema,
  migrate: (persisted) => {
    if (persisted.schemaVersion === AUTH_BROWSER_SCHEMA_VERSION) return persisted.data;
    return {
      type: 'auth-result' as const,
      requestId: persisted.requestId,
      message: normalizeAuthResultMessage(persisted.message),
    };
  },
});

const pendingAuthRedirectDataSchema = z.object({
  surface: authSurfaceSchema,
  returnTo: z.string(),
});
const pendingAuthRedirectEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  pendingAuthRedirectDataSchema,
);
const pendingAuthRedirectPersistedSchema = z.union([
  pendingAuthRedirectEnvelopeSchema,
  createUnversionedLegacySchema(pendingAuthRedirectDataSchema),
]);

export const pendingAuthRedirectCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: pendingAuthRedirectDataSchema,
  persistedSchema: pendingAuthRedirectPersistedSchema,
  migrate: (persisted) => ('schemaVersion' in persisted ? persisted.data : persisted),
});

const embedBootstrapRequestDataSchema = z.object({ grant: z.string() });
const embedBootstrapRequestEnvelopeSchema = createEnvelopeSchema(
  AUTH_BROWSER_SCHEMA_VERSION,
  embedBootstrapRequestDataSchema,
);
const embedBootstrapRequestPersistedSchema = z.union([
  embedBootstrapRequestEnvelopeSchema,
  createUnversionedLegacySchema(embedBootstrapRequestDataSchema),
]);

export const embedBootstrapRequestCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: embedBootstrapRequestDataSchema,
  persistedSchema: embedBootstrapRequestPersistedSchema,
  migrate: (persisted) => ('schemaVersion' in persisted ? persisted.data : persisted),
});

export type AuthErrorCode = z.infer<typeof authErrorCodeSchema>;
export type AuthErrorResponse = z.infer<typeof authErrorResponseDataSchema>;
export type AuthSurface = z.infer<typeof authSurfaceSchema>;
export type AuthWindowMode = z.infer<typeof authWindowModeSchema>;
export type AuthStatus = 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';
export type AuthPromptReason = 'required' | 'expired';
export type AuthResultMessage = z.infer<typeof currentAuthResultMessageSchema>;
export type ResolvedAuthResultMessage = AuthResultMessage & { surface: AuthSurface };
export type AuthResultChannelMessage = z.infer<typeof authResultChannelDataSchema>;
export type PendingAuthRedirect = z.infer<typeof pendingAuthRedirectDataSchema>;
export type EmbedBootstrapRequestData = z.infer<typeof embedBootstrapRequestDataSchema>;

export type AuthPromptState = {
  open: boolean;
  reason: AuthPromptReason;
  error?: string;
  notice?: string;
};

export function isAuthSurface(value: unknown): value is AuthSurface {
  return authSurfaceSchema.safeParse(value).success;
}

export function isAuthWindowMode(value: unknown): value is AuthWindowMode {
  return authWindowModeSchema.safeParse(value).success;
}

export function isAuthRequestId(value: unknown): value is string {
  return authRequestIdSchema.safeParse(value).success;
}

export function encodeAuthErrorResponse(error: AuthErrorCode) {
  return authErrorResponseCodec.encode({ error });
}

export function decodeAuthErrorResponse(value: unknown): AuthErrorResponse | null {
  const decoded = authErrorResponseCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function encodeAuthResultMessage(value: AuthResultMessage) {
  return authResultMessageCodec.encode(value);
}

export function decodeAuthResultMessage(value: unknown): AuthResultMessage | null {
  const decoded = authResultMessageCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function isAuthResultMessage(value: unknown): value is AuthResultMessage {
  return currentAuthResultMessageSchema.safeParse(value).success;
}

export function encodeAuthResultChannelMessage(
  requestId: string,
  message: AuthResultMessage,
) {
  return authResultChannelCodec.encode({ type: 'auth-result', requestId, message });
}

export function decodeAuthResultChannelMessage(value: unknown): AuthResultChannelMessage | null {
  const decoded = authResultChannelCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function isAuthResultChannelMessage(value: unknown): boolean {
  return decodeAuthResultChannelMessage(value) !== null;
}

export function encodePendingAuthRedirect(value: PendingAuthRedirect) {
  return pendingAuthRedirectCodec.encode(value);
}

export function decodePendingAuthRedirect(value: unknown): PendingAuthRedirect | null {
  const decoded = pendingAuthRedirectCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function isPendingAuthRedirect(value: unknown): value is PendingAuthRedirect {
  return pendingAuthRedirectDataSchema.safeParse(value).success;
}

export function encodeEmbedBootstrapRequest(value: EmbedBootstrapRequestData) {
  return embedBootstrapRequestCodec.encode(value);
}

export function decodeEmbedBootstrapRequest(value: unknown): EmbedBootstrapRequestData | null {
  const decoded = embedBootstrapRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function resolveAuthResultMessage(
  value: unknown,
  expectedSurface?: AuthSurface,
): ResolvedAuthResultMessage | null {
  const message = decodeAuthResultMessage(value);
  if (!message) return null;
  if (message.surface && expectedSurface && message.surface !== expectedSurface) return null;
  const surface = message.surface ?? expectedSurface;
  return surface ? { ...message, surface } : null;
}
