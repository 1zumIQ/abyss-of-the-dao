import 'server-only';

import {
  verifiedAuthSessionSchema,
  type AuthPrincipal,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  readRequestSession,
  type AuthSessionSource,
} from '@daoyuan/auth/session/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type AuthPrincipalReadOptions = Readonly<{
  sources?: readonly AuthSessionSource[];
  now?: Date;
}>;

type VerifiedSessionContext = Readonly<{ source: AuthSessionSource; sessionKey: string; session: VerifiedAuthSession }>;

const verifiedSessionContext = Effect.fn('auth.principal.read-verified-session')(function* (
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
  options: AuthPrincipalReadOptions,
): Effect.fn.Return<VerifiedSessionContext | null, unknown> {
  const requestSession = yield* portStep(() => readRequestSession(
    request,
    readAuthSessionRuntimeConfig(environment),
    options.now,
    options.sources ?? AUTH_SESSION_PRIMARY_ONLY,
  ));
  if (!requestSession) return null;
  const { source, session } = requestSession;
  return {
    source,
    sessionKey: session.sessionKey,
    session: verifiedAuthSessionSchema.parse({
      principal: { provider: 'discord', subject: session.id },
      identitySnapshot: {
        username: session.username,
        displayName: session.displayName,
        avatarHash: session.avatarHash,
      },
      issuedAt: session.issuedAt,
    }),
  };
});

export function readVerifiedAuthSessionContext(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<VerifiedSessionContext | null> {
  return runPromise(verifiedSessionContext(request, environment, options));
}

export function readVerifiedAuthSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<VerifiedAuthSession | null> {
  return runPromise(verifiedSessionContext(request, environment, options).pipe(
    Effect.map((context) => context?.session ?? null),
  ));
}

export function readAuthPrincipal(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<AuthPrincipal | null> {
  return runPromise(verifiedSessionContext(request, environment, options).pipe(
    Effect.map((context) => context?.session.principal ?? null),
  ));
}
