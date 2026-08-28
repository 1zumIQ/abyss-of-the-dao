import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  daoyuanWikiLegalVersionSchema,
} from './legal';

export const DISCORD_AUTH_START_SCHEMA_VERSION = 1 as const;

export const AUTH_RETURN_TO_MAX_CHARS = 2_048;
export const AUTH_RETURN_TO_MAX_PATHNAME_CHARS = 1_024;
export const AUTH_RETURN_TO_MAX_SEARCH_CHARS = 1_536;
export const AUTH_RETURN_TO_MAX_HASH_CHARS = 512;

const AUTH_RETURN_TO_VALIDATION_ORIGIN = 'https://auth-return.daoyuan.invalid';
const authSurfaceSchema = z.enum(['settings', 'prompt', 'embed']);
const authWindowModeSchema = z.enum(['popup', 'redirect']);
const authRequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

export type AuthReturnToPath = string & z.BRAND<'AuthReturnToPath'>;
export type DiscordAuthSurface = z.infer<typeof authSurfaceSchema>;
export type DiscordAuthWindowMode = z.infer<typeof authWindowModeSchema>;

type BrowserAuthLocation = Readonly<{
  pathname: string;
  search: string;
  hash: string;
}>;

function canonicalOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:')
      || url.origin !== value
      || url.pathname !== '/'
      || url.search !== ''
      || url.hash !== ''
      || url.username !== ''
      || url.password !== ''
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Canonicalizes a same-origin relative browser destination for an auth round
 * trip. Absolute, scheme-relative, backslash, oversized, and invalid origins
 * fail closed so callers can never turn the OAuth start route into an open
 * redirect.
 */
export function normalizeAuthReturnTo(
  value: unknown,
  authOrigin = AUTH_RETURN_TO_VALIDATION_ORIGIN,
): AuthReturnToPath | null {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > AUTH_RETURN_TO_MAX_CHARS
    || !value.startsWith('/')
    || value.startsWith('//')
    || value.includes('\\')
  ) {
    return null;
  }

  const origin = canonicalOrigin(authOrigin);
  if (!origin) return null;

  try {
    const url = new URL(value, origin);
    const normalized = `${url.pathname}${url.search}${url.hash}`;
    if (
      url.origin !== origin
      || url.pathname.length > AUTH_RETURN_TO_MAX_PATHNAME_CHARS
      || url.search.length > AUTH_RETURN_TO_MAX_SEARCH_CHARS
      || url.hash.length > AUTH_RETURN_TO_MAX_HASH_CHARS
      || normalized.length > AUTH_RETURN_TO_MAX_CHARS
    ) {
      return null;
    }
    return normalized as AuthReturnToPath;
  } catch {
    return null;
  }
}

/** Preserves the complete browser location while applying the Auth return-path boundary. */
export function normalizeAuthReturnToLocation(
  location: BrowserAuthLocation,
  authOrigin = AUTH_RETURN_TO_VALIDATION_ORIGIN,
): AuthReturnToPath | null {
  if (
    (location.search !== '' && !location.search.startsWith('?'))
    || (location.hash !== '' && !location.hash.startsWith('#'))
  ) {
    return null;
  }
  return normalizeAuthReturnTo(
    `${location.pathname}${location.search}${location.hash}`,
    authOrigin,
  );
}

export const authReturnToPathSchema = z.unknown().transform((value, context) => {
  const normalized = normalizeAuthReturnTo(value);
  if (normalized === null) {
    context.addIssue({
      code: 'custom',
      message: 'Expected a bounded same-origin auth return path',
    });
    return z.NEVER;
  }
  return normalized;
});

const discordAuthStartRequestDataSchema = z.strictObject({
  surface: authSurfaceSchema,
  mode: authWindowModeSchema,
  returnTo: z.string(),
  requestId: authRequestIdSchema.optional(),
  legalVersion: daoyuanWikiLegalVersionSchema,
}).superRefine(({ mode, requestId, surface }, context) => {
  if (surface === 'embed' && (mode !== 'popup' || requestId === undefined)) {
    context.addIssue({
      code: 'custom',
      message: 'Embedded authentication requires a request-bound popup',
    });
  }
});

const discordAuthStartResponseDataSchema = z.strictObject({
  authorizeUrl: z.string().url().max(4_096),
});

function currentCodec<CurrentData>(dataSchema: z.ZodType<CurrentData>) {
  const persistedSchema = createEnvelopeSchema(
    DISCORD_AUTH_START_SCHEMA_VERSION,
    dataSchema,
  );
  return createVersionedEnvelopeCodec({
    schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION,
    dataSchema,
    persistedSchema,
    migrate: (persisted) => persisted.data,
  });
}

export const discordAuthStartRequestCodec = currentCodec(
  discordAuthStartRequestDataSchema,
);
export const discordAuthStartResponseCodec = currentCodec(
  discordAuthStartResponseDataSchema,
);

export type DiscordAuthStartRequest = z.infer<typeof discordAuthStartRequestDataSchema>;
export type DiscordAuthStartResponse = z.infer<typeof discordAuthStartResponseDataSchema>;

export function encodeDiscordAuthStartRequest(value: DiscordAuthStartRequest) {
  const parsed = discordAuthStartRequestDataSchema.parse(value);
  return discordAuthStartRequestCodec.encode({
    ...parsed,
    returnTo: authReturnToPathSchema.parse(parsed.returnTo),
  });
}

export function decodeDiscordAuthStartRequest(
  value: unknown,
): DiscordAuthStartRequest | null {
  const decoded = discordAuthStartRequestCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

export function encodeDiscordAuthStartResponse(value: DiscordAuthStartResponse) {
  return discordAuthStartResponseCodec.encode(value);
}

export function decodeDiscordAuthStartResponse(
  value: unknown,
): DiscordAuthStartResponse | null {
  const decoded = discordAuthStartResponseCodec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}
