import 'server-only';

import { parsePackageGovernanceQuery } from '@/app/workshop/_lib/governance-query';

import {
  workshopPackageGovernanceResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  listWorkshopPublishedPackages,
} from '@daoyuan/workshop-governance/moderation/server/package-governance';
import {
  requirePrimaryAdministrationSession,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createWorkshopModerationReader } from './reader';
import {
  openWorkshopModerationRequest,
  respondWorkshopModerationRoute,
  workshopModerationHttpError,
  workshopModerationValidatedJsonResponse,
  type WorkshopModerationHandlerDependencies,
} from './http';

export function createPackageGovernanceHandlers(
  dependencies: WorkshopModerationHandlerDependencies,
) {
  const read = createWorkshopModerationReader(dependencies.requestIdentity, {
    authenticationRequired:
      'A verified Discord session is required for Workshop package governance',
    forbidden: 'The current Workshop profile cannot govern published packages',
  });
  return Object.freeze({
    listPublishedPackages(request: Request): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        const closed = yield* portStep(() => openWorkshopModerationRequest(
          dependencies,
          request,
          'list_published_packages',
        ));
        if (closed) return closed;
        const query = parsePackageGovernanceQuery(request);
        if (!query) return workshopModerationHttpError('INVALID_REQUEST');
        return yield* portStep(() => respondWorkshopModerationRoute('list_published_packages', request, () => runPromise(Effect.gen(function* () {
          // The persistence adapter validated the page it built.
          return workshopModerationValidatedJsonResponse(
            workshopPackageGovernanceResponseCodec,
            (yield* portStep(() => read(
              request,
              dependencies.environment,
              (actor, transaction) => listWorkshopPublishedPackages(
                actor,
                transaction,
                query,
              ),
            ))),
          );
        }))));
      }));
    },
  });
}

export const packageGovernanceHandlers = createPackageGovernanceHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  requirePrimarySession: requirePrimaryAdministrationSession,
  environment: process.env,
});
