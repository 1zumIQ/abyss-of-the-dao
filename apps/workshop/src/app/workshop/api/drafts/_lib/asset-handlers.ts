import 'server-only';

import {
  deleteDraftAssetBodySchemaV1,
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCoverBodySchemaV1,
  deleteDraftCoverCommandSchemaV1,
  renameDraftAssetBodySchemaV1,
  renameDraftAssetCommandSchemaV1,
} from '@daoyuan/editor/domain/asset-mutations';
import {
  workshopDraftIdSchema,
  workshopDraftLocatorSchema,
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
import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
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
import { runPromise } from '@daoyuan/effect-kit/run';

const draftAssetParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
});

type DynamicParameters = Readonly<Record<string, string>>;

export type WorkshopDraftAssetHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: Readonly<Record<string, string | undefined>>;
  deferCleanupOutbox?: typeof deferWorkshopCleanupOutbox;
}>;

type DraftAssetReferences = Parameters<typeof renameWorkshopDraftAsset>[3];

type DraftAssetCommand = Readonly<{
  data: Readonly<{ draftId: string; assetId: string; expectedRevision: number }>;
}>;

function isWorkshopEnabled(
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

function assembleCommand<Command>(
  schema: z.ZodType<Command>,
  body: Readonly<{ schemaVersion: 1; data: object }>,
  locator: object,
): Command {
  return schema.parse({
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  });
}

export function createWorkshopDraftAssetHttpHandlers(
  dependencies: WorkshopDraftAssetHandlerDependencies,
) {
  const deferCleanupOutbox = dependencies.deferCleanupOutbox ?? deferWorkshopCleanupOutbox;

  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopDraftAssetError('NOT_FOUND', 404);
  }

  function assertMutationBoundary(request: Request, operation: string): Response | null {
    return rejectWorkshopBrowserMutation(
      request, dependencies.environment, 'authoring', operation,
      workshopDraftAssetError,
    );
  }

  function mutateAsset<
    Body extends Readonly<{ schemaVersion: 1; data: object }>,
    Command extends DraftAssetCommand,
    Result,
  >(
    request: Request,
    params: Promise<DynamicParameters>,
    spec: Readonly<{
      operation: 'rename_draft_asset' | 'delete_draft_asset' | 'delete_draft_cover';
      parametersSchema: z.ZodType<object>;
      bodySchema: z.ZodType<Body>;
      commandSchema: z.ZodType<Command>;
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
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      const denied = assertMutationBoundary(request, spec.operation);
      if (denied) return denied;
      const parameters = yield* readWorkshopRouteParameters(params, spec.parametersSchema);
      if (!parameters) return workshopDraftAssetError('NOT_FOUND', 404);
      if (!hasNoQueryParameters(request)) {
        return workshopDraftAssetError('INVALID_REQUEST', 400);
      }
      return yield* portStep(() => respondWorkshopRoute('authoring', Effect.gen(function* () {
        const body = yield* parseWorkshopJson(request, spec.bodySchema).pipe(withFailurePhase('request_decode'));
        if (!body.ok) return workshopDraftAssetError(body.code, body.status);
        const command = runFailurePhaseSync('request_decode', () => assembleCommand(
          spec.commandSchema, body.value, parameters,
        ));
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
      }));
    }));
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
        parametersSchema: draftAssetParametersSchema,
        bodySchema: renameDraftAssetBodySchemaV1,
        commandSchema: renameDraftAssetCommandSchemaV1,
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
        parametersSchema: draftAssetParametersSchema,
        bodySchema: deleteDraftAssetBodySchemaV1,
        commandSchema: deleteDraftAssetCommandSchemaV1,
        toPath: () => null,
        invoke: (actor, transaction, command, references) => deleteWorkshopDraftAsset(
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
        commandSchema: deleteDraftCoverCommandSchemaV1,
        toPath: () => null,
        invoke: (actor, transaction, command, references) => deleteWorkshopDraftCover(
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
