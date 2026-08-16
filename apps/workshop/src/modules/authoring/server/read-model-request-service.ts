import 'server-only';

import {
  draftStylePathSchemaV1,
  entryIdSchema,
} from '@/modules/content/domain';
import {
  workshopDraftIdSchema,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringDashboardV2,
  type WorkshopAuthoringEditorBasicV1,
  type WorkshopAuthoringEditorReadModelV1,
  type WorkshopAuthoringEditorRelationsV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
  type WorkshopAuthoringReadmeReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
  type WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
  WorkshopReadOnlyProfileCallback,
} from '@/modules/identity/server';
import { z } from 'zod';

import type {
  WorkshopAuthoringEditorPageBundle,
  WorkshopAuthoringReadModel,
} from './read-model';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopAuthoringReadModelRequestService = Readonly<{
  getDashboard: (
    request: Request,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringDashboardV2 | null>;
  getEditorShell: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEditorReadModelV1 | null>;
  getEditorPageBundle: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEditorPageBundle | null>;
  getEditorBasic: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEditorBasicV1 | null>;
  getEditorRelations: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEditorRelationsV1 | null>;
  getEntryList: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEntryListV1 | null>;
  getEntry: (
    request: Request,
    address: Readonly<{ draftId: string; entryId: string }>,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringEntryReadModelV1 | null>;
  getReadme: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringReadmeReadModelV1 | null>;
  getStyleList: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringStyleListV1 | null>;
  getStyle: (
    request: Request,
    address: Readonly<{ draftId: string; path: string }>,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringStyleReadModelV1 | null>;
  getAssets: (
    request: Request,
    draftId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringAssetsReadModelV1 | null>;
  getValidationFindings: (
    request: Request,
    address: Readonly<{ draftId: string; offset: number }>,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopAuthoringValidationFindingsPageV1 | null>;
}>;

const findingsOffsetSchema = z.number().int().nonnegative().safe();

export function createWorkshopAuthoringReadModelRequestService<Transaction>(
  identity: WorkshopReadOnlyRequestIdentity<Transaction>,
  readModel: WorkshopAuthoringReadModel<Transaction>,
): WorkshopAuthoringReadModelRequestService {
  async function withActor<Result>(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    read: WorkshopReadOnlyProfileCallback<Transaction, Result>,
  ): Promise<Result | null> {
    const outcome = await identity.withReadOnlyActor<Result>(request, read, environment);
    return outcome?.result ?? null;
  }

  function readDraftSection<Result>(
    request: Request,
    rawDraftId: string,
    environment: WorkshopEnvironment | undefined,
    read: (
      actor: WorkshopActor,
      transaction: Transaction,
      draftId: string,
    ) => Promise<Result>,
  ): Promise<Result | null> {
    const draftId = workshopDraftIdSchema.parse(rawDraftId);
    return withActor<Result>(
      request,
      environment,
      (actor, transaction) => read(actor, transaction, draftId),
    );
  }

  return Object.freeze({
    getDashboard: (request, environment) => withActor(
      request,
      environment,
      (actor, transaction) => readModel.readDashboard(transaction, actor),
    ),
    getEditorShell: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readEditorShell(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getEditorPageBundle: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readEditorPageBundle(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getEditorBasic: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readEditorBasic(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getEditorRelations: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readEditorRelations(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getEntryList: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readEntryList(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getEntry(request, address, environment) {
      const draftId = workshopDraftIdSchema.parse(address.draftId);
      const entryId = entryIdSchema.parse(address.entryId);
      return withActor(
        request,
        environment,
        (actor, transaction) => readModel.readEntry(
          transaction,
          actor,
          { draftId, entryId },
        ),
      );
    },
    getReadme: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readReadme(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getStyleList: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readStyleList(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getStyle(request, address, environment) {
      const draftId = workshopDraftIdSchema.parse(address.draftId);
      const path = draftStylePathSchemaV1.parse(address.path);
      return withActor(
        request,
        environment,
        (actor, transaction) => readModel.readStyle(
          transaction,
          actor,
          { draftId, path },
        ),
      );
    },
    getAssets: (request, draftId, environment) => readDraftSection(
      request,
      draftId,
      environment,
      (actor, transaction, parsedDraftId) => readModel.readAssets(
        transaction,
        actor,
        parsedDraftId,
      ),
    ),
    getValidationFindings(request, address, environment) {
      const draftId = workshopDraftIdSchema.parse(address.draftId);
      const offset = findingsOffsetSchema.parse(address.offset);
      return withActor(
        request,
        environment,
        (actor, transaction) => readModel.readValidationFindings(
          transaction,
          actor,
          { draftId, offset },
        ),
      );
    },
  });
}
