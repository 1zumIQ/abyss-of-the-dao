import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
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
/** Where a sign-in began: account settings, the sign-in prompt or an embedded frame. */
export const authSurfaceSchema = z.enum(['settings', 'prompt', 'embed']);
const authWindowModeSchema = z.enum(['popup', 'redirect']);
/** Binds one popup's start request, OAuth state and result to each other. */
export const authRequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u);

export type AuthReturnToPath = string & z.BRAND<'AuthReturnToPath'>;
export type AuthSurface = z.infer<typeof authSurfaceSchema>;
export type DiscordAuthWindowMode = z.infer<typeof authWindowModeSchema>;

type BrowserAuthLocation = Readonly<{
  pathname: string;
  search: string;
  hash: string;
}>;

/**
 * Canonicalizes a same-origin relative browser destination for an auth round
 * trip. Absolute, scheme-relative, backslash and oversized destinations fail
 * closed so callers can never turn the OAuth start route into an open
 * redirect.
 */
export function normalizeAuthReturnTo(value: unknown): AuthReturnToPath | null {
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

  try {
    const url = new URL(value, AUTH_RETURN_TO_VALIDATION_ORIGIN);
    const normalized = `${url.pathname}${url.search}${url.hash}`;
    if (
      url.origin !== AUTH_RETURN_TO_VALIDATION_ORIGIN
      || url.pathname.length > AUTH_RETURN_TO_MAX_PATHNAME_CHARS
      || url.search.length > AUTH_RETURN_TO_MAX_SEARCH_CHARS
      || url.hash.length > AUTH_RETURN_TO_MAX_HASH_CHARS
      || normalized.length > AUTH_RETURN_TO_MAX_CHARS
      // Removing dot segments can expose a leading `//`, as in `/.//host`.
      || normalized.startsWith('//')
    ) {
      return null;
    }
    return normalized as AuthReturnToPath;
  } catch {
    return null;
  }
}

export function isWorkshopPath(pathname: string): boolean {
  return pathname === '/workshop' || pathname.startsWith('/workshop/');
}

/** `normalizeAuthReturnTo` for a flow that must return to the Workshop. */
export function normalizeWorkshopAuthReturnTo(value: unknown): AuthReturnToPath | null {
  const normalized = normalizeAuthReturnTo(value);
  return normalized !== null
    && isWorkshopPath(new URL(normalized, AUTH_RETURN_TO_VALIDATION_ORIGIN).pathname)
    ? normalized
    : null;
}

/** Preserves the complete browser location while applying the Auth return-path boundary. */
export function normalizeAuthReturnToLocation(location: BrowserAuthLocation): AuthReturnToPath | null {
  if (
    (location.search !== '' && !location.search.startsWith('?'))
    || (location.hash !== '' && !location.hash.startsWith('#'))
  ) {
    return null;
  }
  return normalizeAuthReturnTo(`${location.pathname}${location.search}${location.hash}`);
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

export const discordAuthStartRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION,
  dataSchema: discordAuthStartRequestDataSchema,
});
export const discordAuthStartResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DISCORD_AUTH_START_SCHEMA_VERSION,
  dataSchema: discordAuthStartResponseDataSchema,
});

export type DiscordAuthStartRequest = z.infer<typeof discordAuthStartRequestDataSchema>;
export type DiscordAuthStartResponse = z.infer<typeof discordAuthStartResponseDataSchema>;

export function encodeDiscordAuthStartRequest(value: DiscordAuthStartRequest) {
  const parsed = discordAuthStartRequestDataSchema.parse(value);
  return discordAuthStartRequestCodec.encode({
    ...parsed,
    returnTo: authReturnToPathSchema.parse(parsed.returnTo),
  });
}

export function encodeDiscordAuthStartResponse(value: DiscordAuthStartResponse) {
  return discordAuthStartResponseCodec.encode(value);
}
