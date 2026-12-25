import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { AUTH_BROWSER_SCHEMA_VERSION } from './browser-session';
import { authSurfaceSchema, type AuthSurface } from './discord-navigation';
import * as z from 'zod';

export const AUTH_SESSION_STORAGE_RESULT_KEY = 'daoyuan:auth-result';
export const AUTH_PENDING_REDIRECT_STORAGE_KEY = 'daoyuan:auth-pending-redirect';
export const AUTH_REDIRECT_RESULT_TYPE = 'daoyuan:discord-auth-result';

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

const authResultMessageDataSchema = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal(AUTH_REDIRECT_RESULT_TYPE),
    ok: z.literal(true),
    surface: authSurfaceSchema,
  }),
  z.object({
    type: z.literal(AUTH_REDIRECT_RESULT_TYPE),
    ok: z.literal(false),
    surface: authSurfaceSchema.optional(),
    error: z.enum(['cancelled', 'failed']),
  }),
]);
const authResultMessageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: authResultMessageDataSchema,
});

const pendingAuthRedirectDataSchema = z.object({
  surface: authSurfaceSchema,
  returnTo: z.string(),
});
const pendingAuthRedirectCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: AUTH_BROWSER_SCHEMA_VERSION,
  dataSchema: pendingAuthRedirectDataSchema,
});

export type AuthErrorCode = z.infer<typeof authErrorCodeSchema>;
export type AuthErrorResponse = z.infer<typeof authErrorResponseDataSchema>;
export type AuthStatus = 'unknown' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';
export type AuthPromptReason = 'required' | 'expired';
export type AuthResultMessage = z.infer<typeof authResultMessageDataSchema>;
export type AuthRefusal = Extract<AuthResultMessage, { ok: false }>['error'];
export type ResolvedAuthResultMessage = AuthResultMessage & { surface: AuthSurface };
export type PendingAuthRedirect = z.infer<typeof pendingAuthRedirectDataSchema>;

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

export function encodePendingAuthRedirect(value: PendingAuthRedirect) {
  return pendingAuthRedirectCodec.encode(value);
}

export function decodePendingAuthRedirect(value: unknown): PendingAuthRedirect | null {
  const decoded = pendingAuthRedirectCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

/** Reads a stored result, which must match the surface that the redirect left from. */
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
