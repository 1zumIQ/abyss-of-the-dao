import 'server-only';

import {
  authPrincipalSchema,
  verifiedAuthSessionSchema,
  type AuthPrincipal,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import {
  AuthSessionConfigurationError,
  parseAuthSessionRuntimeConfigSchema,
} from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  readRequestSession,
  type AuthSessionSource,
} from '@daoyuan/auth/session/server';

export type AuthPrincipalReadOptions = Readonly<{
  sources?: readonly AuthSessionSource[];
  now?: Date;
}>;

export async function readVerifiedAuthSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<VerifiedAuthSession | null> {
  const parsedConfig = parseAuthSessionRuntimeConfigSchema(environment);
  if (!parsedConfig.config) {
    throw new AuthSessionConfigurationError(parsedConfig.invalidVariables);
  }
  const requestSession = await readRequestSession(
    request,
    parsedConfig.config,
    options.now,
    options.sources ?? AUTH_SESSION_PRIMARY_ONLY,
  );
  if (!requestSession) return null;
  return verifiedAuthSessionSchema.parse({
    principal: { provider: 'discord', subject: requestSession.session.id },
    identitySnapshot: {
      username: requestSession.session.username,
      displayName: requestSession.session.displayName,
      avatarHash: requestSession.session.avatarHash,
    },
    issuedAt: requestSession.session.issuedAt,
  });
}

export async function readAuthPrincipal(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  options: AuthPrincipalReadOptions = {},
): Promise<AuthPrincipal | null> {
  const session = await readVerifiedAuthSession(request, environment, options);
  return session ? authPrincipalSchema.parse(session.principal) : null;
}
