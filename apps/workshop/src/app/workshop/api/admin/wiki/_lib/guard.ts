import 'server-only';

import { portStep } from '@daoyuan/effect-kit/ports';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';

import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';

import {
  projectWorkshopPublisherAdminHttpError,
  rejectWorkshopPublisherAdminMutation,
  workshopPublisherAdminHttpError,
} from '../../_lib/http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * The checks every Wiki administration route makes before its own work, in this order: the zone,
 * the browser write boundary of a mutation, the request's shape, then access. Failures leave
 * through the shared administration projection. A route checks its query and body after access.
 */
export function createWikiAdministrationGuard<Actor>({ environment, requireAccess }: Readonly<{
  environment: WorkshopEnvironment;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<Actor>;
}>) {
  return Effect.fn('workshop.api.guard')(function* (
    request: Request,
    operation: string,
    method: 'GET' | 'POST',
    run: (actor: Actor) => Effect.Effect<Response, unknown>,
  ): Effect.fn.Return<Response, unknown> {
    if (!isWorkshopZoneEnabled(environment)) {
      return workshopPublisherAdminHttpError('NOT_FOUND');
    }
    if (method === 'POST') {
      const denied = rejectWorkshopPublisherAdminMutation(request, environment, operation);
      if (denied) return denied;
    }
    if (request.method !== method || (method === 'GET' && request.body !== null)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      const actor = yield* portStep(() => requireAccess(request, environment));
      return yield* run(actor);
    }), {
      request,
      subsystem: 'administration',
      operation,
      project: projectWorkshopPublisherAdminHttpError,
    }));
  });
}
