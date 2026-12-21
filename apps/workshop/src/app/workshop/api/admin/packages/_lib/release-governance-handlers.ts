import 'server-only';

import { parseReleaseGovernanceQuery } from '@/app/workshop/_lib/governance-query';

import { z } from 'zod';

import {
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  readWorkshopPackageReleases,
} from '@daoyuan/workshop-governance/moderation/server/release-governance';
import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';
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
  workshopModerationJsonResponse,
  type WorkshopModerationHandlerDependencies,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const packageParametersSchema = z.object({
  packageRecordId: workshopModerationPackageRecordIdSchema,
});
export function createReleaseGovernanceHandlers(
  dependencies: WorkshopModerationHandlerDependencies,
) {
  const read = createWorkshopModerationReader(dependencies.requestIdentity, {
    authenticationRequired:
      'A verified Discord session is required for Workshop release governance',
    forbidden: 'The current Workshop profile cannot govern package releases',
  });
  return Object.freeze({
    readPackageReleases(
      request: Request,
      params: Promise<DynamicParameters>,
    ): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        const closed = yield* portStep(() => openWorkshopModerationRequest(
          dependencies,
          request,
          'read_package_releases',
        ));
        if (closed) return closed;
        const parameters = yield* readWorkshopRouteParameters(params, packageParametersSchema);
        if (!parameters) return workshopModerationHttpError('NOT_FOUND');
        const query = parseReleaseGovernanceQuery(request);
        if (!query) return workshopModerationHttpError('INVALID_REQUEST');
        return yield* portStep(() => respondWorkshopModerationRoute('read_package_releases', request, () => runPromise(Effect.gen(function* () {
          const model = yield* portStep(() => read(
            request,
            dependencies.environment,
            (actor, transaction) => readWorkshopPackageReleases(
              actor,
              transaction,
              parameters.packageRecordId,
              query,
            ),
          ));
          if (model === null) return workshopModerationHttpError('NOT_FOUND');
          return workshopModerationJsonResponse(
            workshopPackageReleaseGovernanceResponseCodec,
            model,
          );
        }))));
      }));
    },
  });
}

export const releaseGovernanceHandlers = createReleaseGovernanceHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  requirePrimarySession: requirePrimaryAdministrationSession,
  environment: process.env,
});
