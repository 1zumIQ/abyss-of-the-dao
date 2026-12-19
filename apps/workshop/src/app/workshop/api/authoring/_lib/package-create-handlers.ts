import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { createPackageDraftCommandSchemaV1 } from '@daoyuan/editor/authoring/domain';
import {
  WorkshopAuthoringError,
} from '@daoyuan/editor/domain/contracts';
import { readWorkshopBundleDraft } from '@/platform/replacements/runtime';
import { createWorkshopPackageDraft } from '@daoyuan/editor/authoring/server/package-create';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { findPostgresError } from '@daoyuan/database/workshop/server';
import { transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopCreatedPackageDraftHttpResponseSchemaV1,
} from './http';
import {
  readAuthoringCommand,
  type WorkshopEnvironment,
} from './mutation-http';
import { WORKSHOP_API_NO_STORE_HEADERS } from '../../_lib/http';
import { runWorkshopRoute, workshopRouteStep } from '@/app/workshop/api/_lib/http-effect';
import { runPromise } from '@daoyuan/effect-kit/run';

const PACKAGE_SLUG_CONSTRAINTS = Object.freeze([
  'workshop_packages_package_id_unique',
  'workshop_packages_mod_owner_slug_unique',
  'workshop_packages_dlc_slug_unique',
]);

function mapPackageSlugConflict(error: unknown): unknown {
  if (!findPostgresError(error, { code: '23505', constraint: PACKAGE_SLUG_CONSTRAINTS })) {
    return error;
  }
  const mapped = new WorkshopAuthoringError(
    'PACKAGE_SLUG_CONFLICT',
    'The Workshop package slug is already in use',
    { cause: error },
  );
  transferFailurePhase(error, mapped);
  return mapped;
}

export type WorkshopPackageCreateHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

export function createWorkshopPackageCreateHttpHandlers(
  dependencies: WorkshopPackageCreateHandlerDependencies,
) {
  function createPackage(
    request: Request,
    type: WorkshopPackageType,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const parsed = yield* portStep(() => readAuthoringCommand(
        request,
        'POST',
        createPackageDraftCommandSchemaV1,
        dependencies.environment,
        type === 'mod' ? 'create_mod' : 'create_dlc',
      ));
      if (!parsed.ok) return parsed.response;

      const operation = type === 'mod' ? 'create_mod' : 'create_dlc';
      const create = Effect.fn(`authoring.${operation}`)(function* () {
        const created = yield* workshopRouteStep(
          () => runCommittedWorkshopMutation(
            dependencies.requestIdentity,
            request,
            (actor, transaction) => createWorkshopPackageDraft(actor, transaction, type, parsed.command, undefined, readWorkshopBundleDraft),
            dependencies.environment,
          ),
          projectWorkshopAuthoringHttpError,
          mapPackageSlugConflict,
        );
        return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
          schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
          data: created,
        }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
      });
      return yield* portStep(() => runWorkshopRoute(create(), {
        request,
        subsystem: 'authoring',
        operation,
        project: projectWorkshopAuthoringHttpError,
      }));
    }));
  }

  return Object.freeze({
    createMod: (request: Request) => createPackage(request, 'mod'),
    createDlc: (request: Request) => createPackage(request, 'dlc'),
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopPackageCreateHttpHandlers = createWorkshopPackageCreateHttpHandlers({
  requestIdentity,
  environment: process.env,
});
