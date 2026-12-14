import 'server-only';

import {
  workshopProfileIdSchema,
  workshopRoleSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopOperatorProfileReader,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { z } from 'zod';

import type { WorkshopRequestAdmission } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import { workshopMaintenanceExecutionEnvironmentSchema } from '@/platform/maintenance';

import { authorizeWorkshopOperatorRequest } from './transport';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * What a verified operator token may do:
 * - `identity.read`: read this operator identity;
 * - `workshop.actor`: act as the configured administrator Profile on the
 *   existing Workshop routes, under that Profile's own current authority.
 */
const workshopOperatorPermissionSchema = z.enum(['identity.read', 'workshop.actor']);

const workshopOperatorWhoamiResponseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    environment: workshopMaintenanceExecutionEnvironmentSchema,
    operator: z.strictObject({
      profileId: workshopProfileIdSchema,
      publisherId: publisherIdSchema,
      roles: z.array(workshopRoleSchema),
    }),
    permissions: z.array(workshopOperatorPermissionSchema),
  }),
});

const workshopOperatorErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHORIZED',
  'OPERATOR_PROFILE_FORBIDDEN',
  'SERVICE_UNAVAILABLE',
]);

const workshopOperatorErrorResponseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    code: workshopOperatorErrorCodeSchema,
    message: z.string(),
  }),
});

function errorResponse(
  status: number,
  code: z.infer<typeof workshopOperatorErrorCodeSchema>,
  message: string,
): Response {
  return workshopBrowserJsonResponse(
    workshopOperatorErrorResponseSchema,
    { schemaVersion: 1, data: { code, message } },
    { status, headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
  );
}

const PROFILE_REFUSALS = Object.freeze({
  missing: 'The configured operator Profile does not exist.',
  inactive: 'The configured operator Profile is not active.',
  'not-administrator': 'The configured operator Profile is not an administrator.',
});

export type WorkshopOperatorWhoamiHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  profiles: WorkshopOperatorProfileReader;
  admit: WorkshopRequestAdmission;
}>;

export function createWorkshopOperatorWhoamiHandler(
  dependencies: WorkshopOperatorWhoamiHandlerDependencies,
): (request: Request) => Promise<Response> {
  return function workshopOperatorWhoami(request) {
    return runPromise(Effect.gen(function* () {
      const authorization = authorizeWorkshopOperatorRequest(
        request,
        dependencies.environment,
        'GET',
      );
      if (!authorization.ok) {
        if (authorization.status === 404) {
          return new Response(null, { status: 404, headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
        }
        return authorization.code === 'UNAUTHORIZED'
          ? errorResponse(401, 'UNAUTHORIZED', 'A valid operator Bearer token is required.')
          : errorResponse(400, 'INVALID_REQUEST', 'The operator request must be a bodyless GET without query parameters.');
      }
      return yield* portStep(() => respondWorkshopRoute('identity', Effect.gen(function* () {
        yield* portStep(() => dependencies.admit(request, { kind: 'operator', subject: authorization.profileId }, dependencies.environment));
        const resolution = yield* portStep(() => dependencies.profiles.readAdministrator(authorization.profileId));
        if (resolution.kind !== 'administrator') {
          return errorResponse(403, 'OPERATOR_PROFILE_FORBIDDEN', PROFILE_REFUSALS[resolution.kind]);
        }
        return workshopBrowserJsonResponse(
          workshopOperatorWhoamiResponseSchema,
          {
            schemaVersion: 1,
            data: {
              environment: authorization.executionEnvironment,
              operator: {
                profileId: resolution.actor.profileId,
                publisherId: resolution.actor.publisherId,
                roles: resolution.actor.roles,
              },
              permissions: ['identity.read', 'workshop.actor'],
            },
          },
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      }), {
        request,
        subsystem: 'identity',
        operation: 'operator_whoami',
        project: () => errorResponse(503, 'SERVICE_UNAVAILABLE', 'The operator identity could not be read. Try again later.'),
      }));
    }));
  };
}
