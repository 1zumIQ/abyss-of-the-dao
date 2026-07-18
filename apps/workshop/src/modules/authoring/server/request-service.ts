import 'server-only';

import {
  WorkshopAuthoringError,
  type AuthoringPackageListItem,
  type CreatedDraftEntry,
  type CreatedPackageDraft,
  type CreatedPortraitVariant,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import {
  commitWorkshopProfileMutation,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import { findPostgresError } from '@/platform/database/server';

import type { WorkshopAuthoringService } from './service';

const PACKAGE_SLUG_CONSTRAINTS = Object.freeze([
  'workshop_packages_package_id_unique',
  'workshop_packages_mod_owner_slug_unique',
  'workshop_packages_dlc_slug_unique',
]);

export type WorkshopAuthoringRequestService = Readonly<{
  createMod: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPackageDraft>;
  createDlc: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPackageDraft>;
  getDraft: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<LoadedAuthoringDraft>;
  listPackages: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<readonly AuthoringPackageListItem[]>;
  saveDraft: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  createEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedDraftEntry>;
  updateEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  convertEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  deleteEntry: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  reorderEntries: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  createPortraitVariant: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CreatedPortraitVariant>;
  deletePortraitVariant: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SavedAuthoringDraft>;
  deleteUnpublishedPackage: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<DeletedUnpublishedPackage>;
}>;

function mapRequestMutationError(error: unknown): never {
  if (findPostgresError(error, { code: '23505', constraint: PACKAGE_SLUG_CONSTRAINTS })) {
    throw new WorkshopAuthoringError(
      'PACKAGE_SLUG_CONFLICT',
      'The Workshop package slug is already in use',
    );
  }
  throw error;
}

export function createWorkshopAuthoringRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  authoring: WorkshopAuthoringService<Transaction>,
): WorkshopAuthoringRequestService {
  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    operation: Parameters<WorkshopRequestIdentity<Transaction>['withMutationActor']>[1],
  ): Promise<Result> {
    try {
      const outcome = await requestIdentity.withMutationActor(request, operation, environment);
      return outcome.result as Result;
    } catch (error) {
      return mapRequestMutationError(error);
    }
  }

  return Object.freeze({
    createMod: (request, command, environment) => withMutation<CreatedPackageDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createMod(actor, transaction, command),
      ),
    ),
    createDlc: (request, command, environment) => withMutation<CreatedPackageDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createDlc(actor, transaction, command),
      ),
    ),

    async getDraft(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => authoring.getDraft(actor, transaction, command),
        environment,
      );
      if (!outcome) {
        throw new WorkshopAuthoringError(
          'DRAFT_NOT_FOUND',
          'The requested Workshop draft does not exist',
        );
      }
      return outcome.result;
    },

    async listPackages(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => authoring.listPackages(actor, transaction, command),
        environment,
      );
      return outcome?.result ?? Object.freeze([]);
    },

    saveDraft: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.saveDraft(actor, transaction, command),
      ),
    ),
    createEntry: (request, command, environment) => withMutation<CreatedDraftEntry>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createEntry(actor, transaction, command),
      ),
    ),
    updateEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.updateEntry(actor, transaction, command),
      ),
    ),
    convertEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.convertEntry(actor, transaction, command),
      ),
    ),
    deleteEntry: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deleteEntry(actor, transaction, command),
      ),
    ),
    reorderEntries: (request, command, environment) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.reorderEntries(actor, transaction, command),
      ),
    ),
    createPortraitVariant: (
      request,
      command,
      environment,
    ) => withMutation<CreatedPortraitVariant>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.createPortraitVariant(actor, transaction, command),
      ),
    ),
    deletePortraitVariant: (
      request,
      command,
      environment,
    ) => withMutation<SavedAuthoringDraft>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deletePortraitVariant(actor, transaction, command),
      ),
    ),
    deleteUnpublishedPackage: (
      request,
      command,
      environment,
    ) => withMutation<DeletedUnpublishedPackage>(
      request,
      environment,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await authoring.deleteUnpublishedPackage(actor, transaction, command),
      ),
    ),
  });
}
