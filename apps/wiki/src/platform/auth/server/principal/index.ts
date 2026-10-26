import 'server-only';

import { AuthConfigError } from '@/platform/auth/server';
import type { AuthPrincipal } from '@daoyuan/auth/contracts';
import { readAuthPrincipal as readSharedAuthPrincipal } from '@daoyuan/auth/server/principal';
import { AuthSessionConfigurationError } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK } from '@daoyuan/auth/session/server';

export type { AuthPrincipal } from '@daoyuan/auth/contracts';

export async function readAuthPrincipal(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<AuthPrincipal | null> {
  try {
    return await readSharedAuthPrincipal(request, environment, {
      sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
    });
  } catch (error) {
    if (error instanceof AuthSessionConfigurationError) throw new AuthConfigError([], { cause: error });
    throw error;
  }
}
