import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  createPackageDraftCommandSchemaV1,
  WorkshopAuthoringError,
} from '@/modules/authoring/domain/contracts';
import { createWorkshopPackageDraft } from '@/modules/authoring/server/package-create';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { findPostgresError } from '@/platform/database/server/postgres-errors';
import { transferWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopCreatedPackageDraftHttpResponseSchemaV1,
} from './authoring-http';
import {
  readAuthoringCommand,
  type WorkshopEnvironment,
} from './authoring-mutation-http';
import { WORKSHOP_API_NO_STORE_HEADERS } from './http';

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
  );
  transferWorkshopFailurePhase(error, mapped);
  return mapped;
}

export type WorkshopPackageCreateHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

export function createWorkshopPackageCreateHttpHandlers(
  dependencies: WorkshopPackageCreateHandlerDependencies,
) {
  async function createPackage(
    request: Request,
    type: 'dlc' | 'mod',
  ): Promise<Response> {
    const parsed = await readAuthoringCommand(
      request,
      'POST',
      createPackageDraftCommandSchemaV1,
      dependencies.environment,
      type === 'mod' ? 'create_mod' : 'create_dlc',
    );
    if (!parsed.ok) return parsed.response;

    try {
      const outcome = await dependencies.requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await createWorkshopPackageDraft(actor, transaction, type, parsed.command),
        ),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: outcome.result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        mapPackageSlugConflict(error),
        'authoring',
        type === 'mod' ? 'create_mod' : 'create_dlc',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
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
