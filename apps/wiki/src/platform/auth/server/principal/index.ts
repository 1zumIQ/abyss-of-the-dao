import 'server-only';

import { AuthConfigError } from '@/platform/auth/server';
import type { AuthPrincipal } from '@daoyuan/auth/contracts';
import { readAuthPrincipal as readSharedAuthPrincipal } from '@daoyuan/auth/server/principal';
import { AuthSessionConfigurationError } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK } from '@daoyuan/auth/session/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type { AuthPrincipal } from '@daoyuan/auth/contracts';

export function readAuthPrincipal(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<AuthPrincipal | null> {
  return runPromise(portStep(() => readSharedAuthPrincipal(request, environment, {
    sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  })).pipe(Effect.mapError((error) => (
    error instanceof AuthSessionConfigurationError ? new AuthConfigError(error.invalidVariables, { cause: error }) : error
  ))));
}
