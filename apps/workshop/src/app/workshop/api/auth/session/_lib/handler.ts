import 'server-only';

import {
  authSessionResponseCodec,
  type AuthSessionResponse,
} from '@daoyuan/auth/contracts';
import {
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  inspectRequestSession,
} from '@daoyuan/auth/session/server';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export type WorkshopSessionHandlerDependencies = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  now?: () => Date;
}>;

export function createWorkshopSessionHandler(
  dependencies: WorkshopSessionHandlerDependencies = {},
) {
  const environment = dependencies.environment ?? process.env;
  const now = dependencies.now ?? (() => new Date());

  return function workshopSessionHandler(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      return yield* portStep(() => respondWorkshopRoute('session', Effect.gen(function* () {
        const config = readAuthSessionRuntimeConfig(environment);
        if (config.environment === 'production') {
          return new Response(null, {
            status: 404,
            headers: {
              ...WORKSHOP_API_NO_STORE_HEADERS,
              'Content-Length': '0',
            },
          });
        }
        const inspection = yield* portStep(() => inspectRequestSession(
          request,
          config,
          now(),
          AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
        ));
        const session: AuthSessionResponse = inspection.authenticated
          ? {
              authenticated: true,
              profile: {
                username: inspection.requestSession.session.username,
                displayName: inspection.requestSession.session.displayName,
                avatarUrl: null,
              },
              sessionKey: inspection.requestSession.session.sessionKey,
              expiresAt: new Date(
                inspection.requestSession.session.expiresAt * 1_000,
              ).toISOString(),
            }
          : {
              authenticated: false,
              reason: inspection.reason,
            };
        return workshopBrowserJsonResponse(
          authSessionResponseCodec.currentSchema,
          authSessionResponseCodec.encode(session),
          { headers: WORKSHOP_API_NO_STORE_HEADERS },
        );
      }), {
        request,
        subsystem: 'session',
        operation: 'inspect_session',
        project: () => new Response(null, {
          status: 503,
          headers: {
            ...WORKSHOP_API_NO_STORE_HEADERS,
            'Content-Length': '0',
          },
        }),
      }));
    }));
  };
}
