import 'server-only';

import type { AuthSessionResponse } from '@/modules/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  inspectRequestSession as inspectSharedRequestSession,
  readRequestSession as readSharedRequestSession,
  type DiscordSession,
  type RequestSession,
  type RequestSessionInspection,
} from '@daoyuan/auth/session/server';

export {
  AUTH_SESSION_AUDIENCE,
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  AUTH_SESSION_SCHEMA_VERSION,
  AUTH_SESSION_TTL_SECONDS,
  LEGACY_AUTH_SESSION_AUDIENCE,
  createDiscordSessionToken,
  decryptDiscordSessionToken,
} from '@daoyuan/auth/session/server';
export type {
  AuthSessionSource,
  DiscordIdentity,
  DiscordSession,
  RequestSession,
  RequestSessionInspection,
  RequestSessionUnauthenticatedReason,
} from '@daoyuan/auth/session/server';

export function inspectRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSessionInspection> {
  // Wiki owns the embed-session lifecycle; other consumers keep the shared
  // verifier's primary-only default.
  return inspectSharedRequestSession(
    request,
    config,
    now,
    AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  );
}

export function readRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSession | null> {
  // Wiki owns the embed-session lifecycle; other consumers keep the shared
  // verifier's primary-only default.
  return readSharedRequestSession(
    request,
    config,
    now,
    AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  );
}

export function readPrimaryRequestSession(
  request: Request,
  config: AuthSessionRuntimeConfig,
  now = new Date(),
): Promise<RequestSession | null> {
  return readSharedRequestSession(
    request,
    config,
    now,
    AUTH_SESSION_PRIMARY_ONLY,
  );
}

export function toAuthSessionResponse(session: DiscordSession): AuthSessionResponse {
  return {
    authenticated: true,
    profile: {
      username: session.username,
      displayName: session.displayName,
      avatarUrl: session.avatarHash ? '/api/auth/discord/avatar' : null,
    },
    sessionKey: session.sessionKey,
    expiresAt: new Date(session.expiresAt * 1000).toISOString(),
  };
}
