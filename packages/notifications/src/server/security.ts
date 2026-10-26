import 'server-only';

import { readAuthSessionRuntimeConfig, parseAuthOriginRuntimeConfigSchema } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK, readRequestSession } from '@daoyuan/auth/session/server';

export async function readNotificationSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const session = await readRequestSession(
    request,
    readAuthSessionRuntimeConfig(environment),
    new Date(),
    AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  );
  if (!session || session.session.expiresAt * 1_000 <= Date.now()) return null;
  return { subject: session.session.id, expiresAt: session.session.expiresAt * 1_000 };
}

export function hasNotificationOrigin(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const { config } = parseAuthOriginRuntimeConfigSchema(environment);
  return !!config && new URL(request.url).origin === config.authOrigin
    && request.headers.get('origin') === config.authOrigin;
}
