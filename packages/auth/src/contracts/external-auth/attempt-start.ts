import * as z from 'zod';

import { isExternalAuthEmbedReturnTo } from './return-path';

export const externalAuthAttemptIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);
export const dpopAttemptIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/u);

/** How a system browser starts the OAuth round trip of a bound sign-in attempt. */
export type AuthAttemptStart =
  | Readonly<{ surface: 'embed'; mode: 'external'; returnTo: string; attemptId: string }>
  | Readonly<{ mode: 'dpop'; attemptId: string }>;

const AUTH_START_PATH = '/api/auth/discord/start';
const START_PARAMETERS = {
  external: ['surface', 'mode', 'returnTo', 'attemptId'],
  dpop: ['mode', 'attemptId'],
} as const;

export function buildAuthAttemptStartUrl(origin: string, start: AuthAttemptStart): string {
  const url = new URL(AUTH_START_PATH, origin);
  for (const [key, value] of Object.entries(start)) url.searchParams.set(key, value);
  return url.toString();
}

function hasExactKeys(params: URLSearchParams, expected: readonly string[]): boolean {
  // Count pairs by iteration: URLSearchParams.size needs Chrome/Edge 113+.
  // With one pair per expected key, no key is duplicated or unexpected.
  return [...params.keys()].length === expected.length && expected.every((key) => params.has(key));
}

/**
 * The attempt a start query names, or null. Parameters may come in any order,
 * but each must appear once and no other may. `readReturnTo` lets the server
 * canonicalize the return path before the same rule applies to it.
 */
export function parseAuthAttemptStart(
  params: URLSearchParams,
  readReturnTo: (value: string | null) => string | null = (value) => value,
): AuthAttemptStart | null {
  const attemptId = params.get('attemptId');
  if (params.get('mode') === 'dpop') {
    const parsed = dpopAttemptIdSchema.safeParse(attemptId);
    return hasExactKeys(params, START_PARAMETERS.dpop) && parsed.success
      ? { mode: 'dpop', attemptId: parsed.data }
      : null;
  }
  const returnTo = readReturnTo(params.get('returnTo'));
  return hasExactKeys(params, START_PARAMETERS.external)
    && params.get('mode') === 'external'
    && params.get('surface') === 'embed'
    && isExternalAuthEmbedReturnTo(returnTo)
    && isExternalAuthAttemptId(attemptId)
    ? { surface: 'embed', mode: 'external', returnTo, attemptId }
    : null;
}

export function isExternalAuthAttemptId(value: unknown): value is string {
  return externalAuthAttemptIdSchema.safeParse(value).success;
}

/** The attempt an exact start URL on `origin` names, or null. */
export function readAuthAttemptStartUrl(href: string, origin: string): AuthAttemptStart | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return url.origin === origin
    && url.username === ''
    && url.password === ''
    && url.pathname === AUTH_START_PATH
    && url.hash === ''
    ? parseAuthAttemptStart(url.searchParams)
    : null;
}
