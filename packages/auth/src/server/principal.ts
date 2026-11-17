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

export type AuthPrincipalReadOptions = Readonly<{
  sources?: readonly AuthSessionSource[];
  now?: Date;
}>;

export async function readVerifiedAuthSessionContext(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<Readonly<{ source: AuthSessionSource; sessionKey: string; session: VerifiedAuthSession }> | null> {
  const requestSession = await readRequestSession(
    request,
    readAuthSessionRuntimeConfig(environment),
    options.now,
    options.sources ?? AUTH_SESSION_PRIMARY_ONLY,
  );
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
}

export async function readVerifiedAuthSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<VerifiedAuthSession | null> {
  return (await readVerifiedAuthSessionContext(request, environment, options))?.session ?? null;
}

export async function readAuthPrincipal(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<AuthPrincipal | null> {
  const session = await readVerifiedAuthSession(request, environment, options);
  return session?.principal ?? null;
}
