import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  authSessionResponseCodec,
} from './browser-session';
import { z } from 'zod';

export const AUTH_RESULT_CHANNEL_NAME = 'daoyuan:auth-result-channel';
export const AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result';
export const AUTH_PENDING_REDIRECT_STORAGE_KEY = 'daoyuan:auth-pending-redirect';
export const AUTH_POPUP_MESSAGE_TYPE = 'daoyuan:discord-auth-result';

const authSurfaceSchema = z.enum(['settings', 'prompt', 'embed']);
const authRequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

const authErrorCodeSchema = z.enum([
  'AUTH_UNAVAILABLE',
  'FORBIDDEN',
  'INVALID_REQUEST',
  'UNAUTHORIZED',
]);
const authErrorResponseDataSchema = z.object({ error: authErrorCodeSchema });
const authErrorResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authErrorResponseDataSchema,
});

export const authHttpResponseSchema = z.union([
  authSessionResponseCodec.currentSchema,
  authErrorResponseCodec.currentSchema,
]);

const authResultMessageDataSchema = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal(AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(true),
    surface: authSurfaceSchema,
    grant: z.string().optional(),
    requestId: authRequestIdSchema.optional(),
  }),
  z.object({
    type: z.literal(AUTH_POPUP_MESSAGE_TYPE),
    ok: z.literal(false),
    surface: authSurfaceSchema.optional(),
    error: z.enum(['cancelled', 'failed']),
    requestId: authRequestIdSchema.optional(),
  }),
]);
const authResultMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authResultMessageDataSchema,
});

const authResultChannelDataSchema = z.object({
  type: z.literal('auth-result'),
  requestId: authRequestIdSchema,
  message: authResultMessageDataSchema,
});
const authResultChannelCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authResultChannelDataSchema,
});

const pendingAuthRedirectDataSchema = z.object({
  surface: authSurfaceSchema,
  returnTo: z.string(),
});
const pendingAuthRedirectCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: pendingAuthRedirectDataSchema,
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

const embedBootstrapRequestCodec = createVersionedEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: embedBootstrapRequestDataSchema,
  persistedSchema: embedBootstrapRequestPersistedSchema,
  migrate: (persisted) => persisted,
});

export type AuthErrorCode = z.infer<typeof authErrorCodeSchema>;
export type AuthErrorResponse = z.infer<typeof authErrorResponseDataSchema>;
export type AuthSurface = z.infer<typeof authSurfaceSchema>;
export type AuthStatus = 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';
export type AuthPromptReason = 'required' | 'expired';
export type AuthResultMessage = z.infer<typeof authResultMessageDataSchema>;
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

export function encodeAuthErrorResponse(error: AuthErrorCode) {
  return authErrorResponseCodec.encode({ error });
}

export function encodeAuthResultMessage(value: AuthResultMessage) {
  return authResultMessageCodec.encode(value);
}

export function decodeAuthResultMessage(value: unknown): AuthResultMessage | null {
  const decoded = authResultMessageCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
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

export function encodePendingAuthRedirect(value: PendingAuthRedirect) {
  return pendingAuthRedirectCodec.encode(value);
}

export function decodePendingAuthRedirect(value: unknown): PendingAuthRedirect | null {
  const decoded = pendingAuthRedirectCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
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
  return message ? resolveAuthResultSurface(message, expectedSurface) : null;
}

/** Binds an already-decoded result, such as a result-channel member, to the pending surface. */
export function resolveAuthResultSurface(
  message: AuthResultMessage,
  expectedSurface?: AuthSurface,
): ResolvedAuthResultMessage | null {
  if (message.surface && expectedSurface && message.surface !== expectedSurface) return null;
  const surface = message.surface ?? expectedSurface;
  return surface ? { ...message, surface } : null;
}
