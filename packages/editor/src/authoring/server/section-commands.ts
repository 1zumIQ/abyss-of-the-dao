import 'server-only';

import { isResourceReplacement, type patchResourceSchema } from '@daoyuan/domain/entry-content/resource';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { requireReplacementEvaluation } from '@daoyuan/editor/domain/entry-replacements';
import type { preparePatchUpload } from '@daoyuan/assets/server/entry-content-operations';
import type { z } from 'zod';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { drizzleDraftAdmission } from './drizzle-draft-admission';

import {
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftEntryLocatorSchema,
  workshopDraftLocatorSchema,
  workshopDraftStyleLocatorSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  convertDraftEntryBodySchemaV1,
  convertDraftEntryCommandSchemaV1,
  createDraftEntryBodySchema,
  createDraftEntryCommandSchema,
  createdDraftEntrySchemaV1,
  deleteDraftEntriesBodySchemaV1,
  deleteDraftEntriesCommandSchemaV1,
  deleteDraftEntryBodySchemaV1,
  deleteDraftEntryCommandSchemaV1,
  disableEntryRecursionBodySchemaV1,
  disableEntryRecursionCommandSchemaV1,
  importDraftEntriesBodySchema,
  importDraftEntriesCommandSchema,
  reorderDraftEntriesBodySchema,
  reorderDraftEntriesCommandSchema,
  updateDraftEntryBodySchema,
  updateDraftEntryCommandSchema,
  updateDraftEntryMetadataBodySchemaV3,
  updateDraftEntryMetadataCommandSchemaV3,
  type CreateDraftEntryCommand,
  type UpdateDraftEntryCommand,
  type ImportDraftEntriesCommand,
  type UpdateDraftEntryMetadataCommandV3,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  createDraftStyleBodySchemaV1,
  createDraftStyleCommandSchemaV1,
  deleteDraftStyleBodySchemaV1,
  deleteDraftStyleCommandSchemaV1,
  reorderDraftStylesBodySchemaV1,
  reorderDraftStylesCommandSchemaV1,
  updateDraftBasicBodySchemaV1,
  updateDraftBasicCommandSchemaV1,
  updateDraftOpeningPresetsBodySchemaV2,
  updateDraftOpeningPresetsCommandSchemaV2,
  updateDraftReadmeBodySchemaV1,
  updateDraftReadmeCommandSchemaV1,
  updateDraftStyleBodySchemaV1,
  updateDraftStyleCommandSchemaV1,
} from '@daoyuan/editor/domain/section-mutations';
import {
  requireWorkshopAuthoringEntrySize,
  WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import { WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES } from '@daoyuan/editor/domain/tavern-json-import';
import { hasWorkshopPackageMutationCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  asAuthoringAttachmentFailure,
  convertWorkshopDraftEntry,
  createWorkshopDraftEntry,
  createWorkshopDraftStyle,
  deleteWorkshopDraftEntries,
  deleteWorkshopDraftEntry,
  deleteWorkshopDraftStyle,
  disableWorkshopDraftEntryRecursion,
  importWorkshopDraftEntries,
  reorderWorkshopDraftEntries,
  reorderWorkshopDraftStyles,
  updateWorkshopDraftBasic,
  updateWorkshopDraftEntry,
  updateWorkshopDraftEntryMetadata,
  updateWorkshopDraftOpeningPresets,
  updateWorkshopDraftReadme,
  updateWorkshopDraftStyle,
  type WorkshopDraftImportEntryContent,
} from './section-mutations';
import {
  readReplacementOriginal,
  unavailableWorkshopReplacementOriginalReader,
  type WorkshopReplacementOriginalReader,
} from './replacement-originals';

type DraftAccessCheck = (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) => Promise<void>;
type CheckDraftAccess = (check: DraftAccessCheck) => Promise<WorkshopActor>;

/**
 * One authoring command as an HTTP route delivers it: the request body, the
 * route parameters (its locator), the command assembled from both, the
 * operation name failures report, the command's JSON byte budget, the
 * committed result and the operation that runs it.
 */
export type WorkshopAuthoringCommand<
  Body = unknown,
  Locator = unknown,
  Command = unknown,
  Result = unknown,
> = Readonly<{
  bodySchema: z.ZodType<Body>;
  parametersSchema: z.ZodType<Locator>;
  commandSchema: z.ZodType<Command>;
  operation: string;
  maxBytes: number;
  resultSchema: z.ZodType<Result>;
  /** Resolve immutable external inputs after access checks and before opening the write transaction. */
  prepare?(command: Command, checkAccess: CheckDraftAccess): Promise<(
    actor: WorkshopActor, transaction: WorkshopDatabaseTransaction,
  ) => Promise<Result>>;
  invoke(
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    command: Command,
  ): Promise<Result>;
}>;

/** What the delivering App supplies to the section commands that depend on it. */
export type WorkshopDraftSectionCommandPorts = Readonly<{
  /** The Editor script availability for the request; every script resource action requires it. */
  scriptAuthoringEnabled: () => Promise<boolean>;
  /** The deployment whose entry-content uploads an import attaches. */
  deploymentEnvironment: () => WorkshopDraftImportEntryContent['environment'];
  /**
   * Exact originals of replacement targets. Until the App connects one, every
   * replacement command fails with `REPLACEMENT_ORIGINAL_UNAVAILABLE`.
   */
  replacementOriginals?: WorkshopReplacementOriginalReader;
  uploadPatch?: (input: Parameters<typeof preparePatchUpload>[1]) => ReturnType<typeof preparePatchUpload>;
}>;

const ENTRY_COMMAND_MAX_BYTES = WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_MAX_BYTES;
const README_COMMAND_MAX_BYTES = WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_MAX_BYTES;
const OPENING_PRESETS_COMMAND_MAX_BYTES =
  WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_MAX_BYTES;
const STYLE_COMMAND_MAX_BYTES = WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_MAX_BYTES;
const TAVERN_IMPORT_COMMAND_MAX_BYTES =
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES + WORKSHOP_AUTHORING_COMMAND_MAX_BYTES;

/** The Draft section commands, keyed by command, with the App's ports bound once. */
export function createWorkshopDraftSectionCommands(ports: WorkshopDraftSectionCommandPorts) {
  const originals = ports.replacementOriginals ?? unavailableWorkshopReplacementOriginalReader;

  function prepareEntry<Command extends CreateDraftEntryCommand | UpdateDraftEntryCommand, Result>(
    save: (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction, command: Command,
      options?: Parameters<typeof createWorkshopDraftEntry>[3]) => Promise<Result>,
  ) {
    return (command: Command, checkAccess: CheckDraftAccess) => runPromise(Effect.gen(function* () {
      if (!('ownerVersion' in command.data)) {
        return (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) => save(actor, transaction, command);
      }
      const { draftId, expectedRevision, entry: { target }, ownerVersion } = command.data;
      const editor = yield* awaitPort(checkAccess((actor, transaction) => runPromise(Effect.gen(function* () {
        const owner = yield* awaitPort(drizzleDraftAdmission.readDraftPackage(transaction, draftId));
        if (!owner || !hasWorkshopPackageMutationCapability(actor, owner.packageType, owner.ownerProfileId, 'edit_owned_mod')) {
          throw new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'The Workshop Draft does not exist');
        }
        const draft = yield* awaitPort(drizzleDraftAdmission.readDraftState(transaction, draftId));
        if (!draft || draft.frozen) throw new WorkshopAuthoringError('DRAFT_NOT_EDITABLE', 'The draft is not editable');
        if (draft.revision !== expectedRevision) throw new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'The draft revision is stale');
      }))));
      const original = yield* awaitPort(readReplacementOriginal(originals, target, ownerVersion));
      const needsScripts = editorEntryKind(original.kind).requiresScriptEditing;
      const scriptAuthoringEnabled = needsScripts && (yield* awaitPort(ports.scriptAuthoringEnabled()));
      if (needsScripts && !scriptAuthoringEnabled) {
        throw new WorkshopAuthoringError('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available');
      }
      const { entry } = command.data;
      if (isResourceReplacement(entry)) {
        requireWorkshopAuthoringEntrySize(entry);
        const content = requireReplacementEvaluation({ ...entry, original }, new Set());
        const effective = { type: entry.type, content };
        requireWorkshopAuthoringEntrySize(effective);
        const resource = {
          type: entry.type, contentVersion: command.data.contentVersion, patch: entry.patch,
        } satisfies z.output<typeof patchResourceSchema>;
        const upload = ports.uploadPatch;
        if (!upload) throw new Error('Replacement resource storage is unavailable');
        const patchResource = yield* awaitPort(upload({
          actor: editor, draftId, resourceKind: resource.type, contentVersion: resource.contentVersion,
          canonicalBytes: new TextEncoder().encode(requireCanonicalJson(resource)),
        })).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(asAuthoringAttachmentFailure));
        return (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) =>
          save(actor, transaction, command, { patchResource: { ...patchResource, scriptAuthoringEnabled } });
      }
      // The ordinary writer rechecks the actor, target, and revision under its locks.
      return (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) =>
        save(actor, transaction, command, { original });
    }));
  }

  return {
    updateBasic: {
      bodySchema: updateDraftBasicBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: updateDraftBasicCommandSchemaV1,
      operation: 'updateBasic',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: updateWorkshopDraftBasic,
    },
    updateReadme: {
      bodySchema: updateDraftReadmeBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: updateDraftReadmeCommandSchemaV1,
      operation: 'updateReadme',
      maxBytes: README_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: updateWorkshopDraftReadme,
    },
    updateOpeningPresets: {
      bodySchema: updateDraftOpeningPresetsBodySchemaV2,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: updateDraftOpeningPresetsCommandSchemaV2,
      operation: 'updateOpeningPresets',
      maxBytes: OPENING_PRESETS_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: updateWorkshopDraftOpeningPresets,
    },
    createStyle: {
      bodySchema: createDraftStyleBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: createDraftStyleCommandSchemaV1,
      operation: 'createStyle',
      maxBytes: STYLE_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: createWorkshopDraftStyle,
    },
    updateStyle: {
      bodySchema: updateDraftStyleBodySchemaV1,
      parametersSchema: workshopDraftStyleLocatorSchema,
      commandSchema: updateDraftStyleCommandSchemaV1,
      operation: 'updateStyle',
      maxBytes: STYLE_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(updateWorkshopDraftStyle),
    },
    deleteStyle: {
      bodySchema: deleteDraftStyleBodySchemaV1,
      parametersSchema: workshopDraftStyleLocatorSchema,
      commandSchema: deleteDraftStyleCommandSchemaV1,
      operation: 'deleteStyle',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(deleteWorkshopDraftStyle),
    },
    reorderStyles: {
      bodySchema: reorderDraftStylesBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: reorderDraftStylesCommandSchemaV1,
      operation: 'reorderStyles',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(reorderWorkshopDraftStyles),
    },
    createEntry: {
      bodySchema: createDraftEntryBodySchema,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: createDraftEntryCommandSchema,
      operation: 'create_entry',
      prepare: prepareEntry(createWorkshopDraftEntry),
      maxBytes: ENTRY_COMMAND_MAX_BYTES,
      resultSchema: createdDraftEntrySchemaV1,
      invoke: createWorkshopDraftEntry,
    },
    importEntries: {
      bodySchema: importDraftEntriesBodySchema,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: importDraftEntriesCommandSchema,
      operation: 'importEntries',
      maxBytes: TAVERN_IMPORT_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      // Regex/script uploads attach in the import's own Draft revision.
      invoke: (actor, transaction, command: ImportDraftEntriesCommand) => importWorkshopDraftEntries(
        actor,
        transaction,
        command,
        {
          entryContent: () => runPromise(Effect.gen(function* () {
  return ({
            environment: ports.deploymentEnvironment(),
            scriptAuthoringEnabled: (yield* awaitPort(ports.scriptAuthoringEnabled())),
          });
})),
        },
      ),
    },
    updateEntry: {
      bodySchema: updateDraftEntryBodySchema,
      parametersSchema: workshopDraftEntryLocatorSchema,
      commandSchema: updateDraftEntryCommandSchema,
      operation: 'updateEntry',
      prepare: prepareEntry(updateWorkshopDraftEntry),
      maxBytes: ENTRY_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: updateWorkshopDraftEntry,
    },
    updateEntryMetadata: {
      bodySchema: updateDraftEntryMetadataBodySchemaV3,
      parametersSchema: workshopDraftEntryLocatorSchema,
      commandSchema: updateDraftEntryMetadataCommandSchemaV3,
      operation: 'updateEntryMetadata',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: (actor, transaction, command: UpdateDraftEntryMetadataCommandV3) => runPromise(Effect.gen(function* () {
  return yield* (
        updateWorkshopDraftEntryMetadata(actor, transaction, command, {
          scriptAuthoringEnabled: (yield* awaitPort(ports.scriptAuthoringEnabled())),
        })
      );
})),
    },
    convertEntry: {
      bodySchema: convertDraftEntryBodySchemaV1,
      parametersSchema: workshopDraftEntryLocatorSchema,
      commandSchema: convertDraftEntryCommandSchemaV1,
      operation: 'convertEntry',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(convertWorkshopDraftEntry),
    },
    deleteEntry: {
      bodySchema: deleteDraftEntryBodySchemaV1,
      parametersSchema: workshopDraftEntryLocatorSchema,
      commandSchema: deleteDraftEntryCommandSchemaV1,
      operation: 'deleteEntry',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(deleteWorkshopDraftEntry),
    },
    deleteEntries: {
      bodySchema: deleteDraftEntriesBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: deleteDraftEntriesCommandSchemaV1,
      operation: 'deleteEntries',
      maxBytes: ENTRY_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: deleteWorkshopDraftEntries,
    },
    disableEntryRecursion: {
      bodySchema: disableEntryRecursionBodySchemaV1,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: disableEntryRecursionCommandSchemaV1,
      operation: 'disableEntryRecursion',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: disableWorkshopDraftEntryRecursion,
    },
    reorderEntries: {
      bodySchema: reorderDraftEntriesBodySchema,
      parametersSchema: workshopDraftLocatorSchema,
      commandSchema: reorderDraftEntriesCommandSchema,
      operation: 'reorderEntries',
      maxBytes: WORKSHOP_AUTHORING_COMMAND_MAX_BYTES,
      resultSchema: savedAuthoringDraftSchemaV1,
      invoke: promiseFunction(reorderWorkshopDraftEntries),
    },
  } as const satisfies Readonly<Record<string, WorkshopAuthoringCommand>>;
}
