import 'server-only';

import {
  deleteDraftAssetBodySchemaV1,
  deleteDraftCoverBodySchemaV1,
  renameDraftAssetBodySchemaV1,
  type DeleteDraftAssetCommandV1,
  type DeleteDraftCoverCommandV1,
} from '@daoyuan/editor/domain/asset-mutations';
import {
  workshopDraftAssetLocatorSchema,
  workshopDraftLocatorSchema,
  type AuthoringMutationBody,
} from '@daoyuan/editor/domain/contracts';
import {
  deleteWorkshopDraftAsset,
  deleteWorkshopDraftCover,
  mutateWorkshopDraftAsset,
  renameWorkshopDraftAsset,
  type DeletedDraftAssetMutation,
} from '@daoyuan/editor/authoring/server/asset-mutations';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { assembleAuthoringCommand } from '@/app/workshop/api/authoring/_lib/mutation-http';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import type { z } from 'zod';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';

import {
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  projectWorkshopDraftAssetError,
  workshopDeletedDraftAssetHttpResponseSchemaV1,
  workshopDraftAssetError,
  workshopRenamedDraftAssetHttpResponseSchemaV1,
} from './asset-http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string>>;

export type WorkshopDraftAssetHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: Readonly<Record<string, string | undefined>>;
  deferCleanupOutbox?: typeof deferWorkshopCleanupOutbox;
}>;

type DraftAssetReferences = Parameters<typeof renameWorkshopDraftAsset>[3];

/** Every asset command names its asset, in the path or, for the cover, in the body. */
type DraftAssetCommand = Readonly<{
  data: Readonly<{ draftId: string; assetId: string; expectedRevision: number }>;
}>;

export function createWorkshopDraftAssetHttpHandlers(
  dependencies: WorkshopDraftAssetHandlerDependencies,
) {
  const deferCleanupOutbox = dependencies.deferCleanupOutbox ?? deferWorkshopCleanupOutbox;

  function disabled(): Response | null {
    return isWorkshopZoneEnabled(dependencies.environment)
      ? null
      : workshopDraftAssetError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request, operation: string): Response | null {
    return rejectWorkshopBrowserMutation(
      request, dependencies.environment, 'authoring', operation,
      workshopDraftAssetError,
    );
  }

  function mutateAsset<
    Body extends AuthoringMutationBody,
    Locator,
    Command extends DraftAssetCommand,
    Result,
  >(
    request: Request,
    params: Promise<DynamicParameters>,
    spec: Readonly<{
      operation: 'rename_draft_asset' | 'delete_draft_asset' | 'delete_draft_cover';
      parametersSchema: z.ZodType<Locator>;
      bodySchema: z.ZodType<Body>;
      assemble: (body: Body, locator: Locator) => Command;
      toPath: (command: Command) => string | null;
      invoke: (
        actor: WorkshopActor,
        transaction: WorkshopDatabaseTransaction,
        command: Command,
        references: DraftAssetReferences,
      ) => Promise<Result>;
      respond: (result: Result) => Response;
    }>,
  ): Promise<Response> {
    // The gates answer inside the route, so a framework params rejection is
    // projected and reported like any other failure of the request.
    return respondWorkshopRoute('authoring', Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const denied = assertMutationBoundary(request, spec.operation);
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, spec.parametersSchema);
      if (!parameters) return workshopDraftAssetError('NOT_FOUND');
      if (!hasNoQueryParameters(request)) {
        return workshopDraftAssetError('INVALID_REQUEST');
      }
      const body = yield* parseWorkshopJson(request, spec.bodySchema).pipe(withFailurePhase('request_decode'));
      if (!body.ok) return workshopDraftAssetError(body.code);
      const command = spec.assemble(body.value, parameters);
      const result = yield* portStep(() => mutateWorkshopDraftAsset(
        dependencies.requestIdentity,
        request,
        command,
        spec.toPath(command),
        spec.invoke,
        dependencies.environment,
      ));
      return spec.respond(result);
    }), {
      request,
      subsystem: 'authoring',
      operation: spec.operation,
      project: projectWorkshopDraftAssetError,
    });
  }

  function deleted(mutation: DeletedDraftAssetMutation): Response {
    for (const outboxId of mutation.cleanupOutboxIds) {
      deferCleanupOutbox(outboxId, dependencies.environment);
    }
    return workshopBrowserJsonResponse(workshopDeletedDraftAssetHttpResponseSchemaV1, {
      schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
      data: mutation.response,
    }, {
      headers: WORKSHOP_API_NO_STORE_HEADERS,
    });
  }

  return Object.freeze({
    renameAsset: (request: Request, params: Promise<DynamicParameters>) => mutateAsset(
      request,
      params,
      {
        operation: 'rename_draft_asset',
        parametersSchema: workshopDraftAssetLocatorSchema,
        bodySchema: renameDraftAssetBodySchemaV1,
        assemble: assembleAuthoringCommand,
        toPath: command => command.data.path,
        invoke: renameWorkshopDraftAsset,
        respond: result => workshopBrowserJsonResponse(
          workshopRenamedDraftAssetHttpResponseSchemaV1,
          { schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION, data: result },
          { headers: WORKSHOP_API_NO_STORE_HEADERS },
        ),
      },
    ),
    deleteAsset: (request: Request, params: Promise<DynamicParameters>) => mutateAsset(
      request,
      params,
      {
        operation: 'delete_draft_asset',
        parametersSchema: workshopDraftAssetLocatorSchema,
        bodySchema: deleteDraftAssetBodySchemaV1,
        assemble: assembleAuthoringCommand,
        toPath: () => null,
        invoke: (actor, transaction, command: DeleteDraftAssetCommandV1, references) => deleteWorkshopDraftAsset(
          actor, transaction, command, references,
        ),
        respond: deleted,
      },
    ),
    deleteCover: (request: Request, params: Promise<DynamicParameters>) => mutateAsset(
      request,
      params,
      {
        operation: 'delete_draft_cover',
        parametersSchema: workshopDraftLocatorSchema,
        bodySchema: deleteDraftCoverBodySchemaV1,
        assemble: assembleAuthoringCommand,
        toPath: () => null,
        invoke: (actor, transaction, command: DeleteDraftCoverCommandV1, references) => deleteWorkshopDraftCover(
          actor, transaction, command, references,
        ),
        respond: deleted,
      },
    ),
  });
}

export const workshopDraftAssetHttpHandlers = createWorkshopDraftAssetHttpHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
});
