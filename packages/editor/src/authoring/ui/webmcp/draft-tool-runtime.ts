'use client';
import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  WikiAgentKnowledgeClientError,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { WebMcpExecutionOptions } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import {
  type AgentKnowledgeSearchPageInput,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  workshopAuthoringEntrySummarySchema,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryOrderingShapeAt,
} from '@daoyuan/domain/entry-content';
import { workshopReleaseInventoryEntryIds } from '@daoyuan/domain/entry-content/facts';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import type { getAssets, getStyle, getStyleList } from '../api/assets';
import type { getBasicSection } from '../api/basic';
import type {
  convertEntry,
  createEntry,
  deleteEntry,
  getEntry,
  getEntryList,
  getEntrySource,
  importEntries,
  reorderEntries,
  updateEntryMetadata,
} from '../api/entries';
import type { getEditorShell } from '../api/editor-shell';
import type { getOpeningPresets, saveOpeningPresets } from '../api/opening-presets';
import type { getReadmeSection } from '../api/readme';
import type {
  createReplacement,
  getReplacementOriginal,
  listReplacementTargets,
  updateReplacement,
} from '../api/replacements';
import type {
  getDraftResolutionPreview,
  getRelationsSection,
  saveRelationsSection,
  searchRegistryTargets,
} from '../api/relations';
import type {
  getDraftDiff,
  getValidationRun,
  startValidation,
  submitDraft,
} from '../api/release';
import {
  presentWorkshopAuthoringFailure,
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
} from '../api/request';
import type { getValidationFindings } from '../api/validation-findings';
import type {
  deleteAsset,
  deleteCover,
  renameAsset,
} from '../api/assets';
import { draftEditorPath, type DraftEditorSection } from '../routes';
import type { DraftReleaseCommandResult } from '../state/release-command';
import {
  DraftMutationObservationError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  type DraftMutationCoordinator,
  type DraftStructuralOperation,
} from '../state/draft-mutation-coordinator';
import {
  type CurrentDraftSectionBinding,
  type CurrentDraftSectionTarget,
} from './draft-tool-contracts';

export const nonnegativeSafeIntegerSchema = z.number().int().nonnegative().safe();
export const expectedDraftRevisionSchema = nonnegativeSafeIntegerSchema.describe(
  "Draft revision this action is based on, available from inspect_draft (such as view=basic). Reload if the revision changed.",
);
export const emptyInputSchema = z.strictObject({});

export const entryCollectionSchema = z.strictObject({
  entries: z.array(workshopAuthoringEntrySummarySchema),
  ...workshopEntryOrderingShapeAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
});

export function orderedEntries(value: z.infer<typeof entryCollectionSchema>) {
  const byId = new Map(value.entries.map((entry) => [entry.entryId, entry]));
  const orderedIds = workshopReleaseInventoryEntryIds(value);
  const ordered = orderedIds.flatMap((entryId) => {
    const entry = byId.get(entryId);
    return entry ? [entry] : [];
  });
  const included = new Set(orderedIds);
  return [...ordered, ...value.entries.filter((entry) => !included.has(entry.entryId))];
}

export interface WorkshopDraftToolApi {
  getEditorShell: typeof getEditorShell;
  getBasicSection: typeof getBasicSection;
  getRelationsSection: typeof getRelationsSection;
  saveRelationsSection: typeof saveRelationsSection;
  getOpeningPresets: typeof getOpeningPresets;
  saveOpeningPresets: typeof saveOpeningPresets;
  getReadmeSection: typeof getReadmeSection;
  getEntryList: typeof getEntryList;
  getEntry: typeof getEntry;
  getStyleList: typeof getStyleList;
  getStyle: typeof getStyle;
  getAssets: typeof getAssets;
  getDraftDiff: typeof getDraftDiff;
  getValidationRun: typeof getValidationRun;
  getValidationFindings: typeof getValidationFindings;
  searchRegistryTargets: typeof searchRegistryTargets;
  getDraftResolutionPreview: typeof getDraftResolutionPreview;
  createEntry: typeof createEntry;
  importEntries: typeof importEntries;
  updateEntryMetadata: typeof updateEntryMetadata;
  getEntrySource: typeof getEntrySource;
  convertEntry: typeof convertEntry;
  deleteEntry: typeof deleteEntry;
  reorderEntries: typeof reorderEntries;
  getReplacementOriginal: typeof getReplacementOriginal;
  listReplacementTargets: typeof listReplacementTargets;
  createReplacement: typeof createReplacement;
  updateReplacement: typeof updateReplacement;
  renameAsset: typeof renameAsset;
  deleteAsset: typeof deleteAsset;
  deleteCover: typeof deleteCover;
  startValidation: typeof startValidation;
  submitDraft: typeof submitDraft;
  searchWikiKnowledge: (
    input: AgentKnowledgeSearchPageInput,
    signal: AbortSignal,
  ) => Promise<unknown>;
  readWikiKnowledge: (
    input: Readonly<{ canonicalPath: string }>,
    signal: AbortSignal,
  ) => Promise<unknown>;
}

export interface DraftToolRuntime {
  api: WorkshopDraftToolApi;
  coordinator: DraftMutationCoordinator;
  editor: WorkshopAuthoringEditorReadModelV1;
  draftId: string;
  getCurrentBinding: () => CurrentDraftSectionBinding | null;
  getStructuralAnchor: () => string | null;
  invalidateCurrentBinding: (token: string) => void;
  mutationToolsEnabled: boolean;
  /** Editor availability of script creation, import and editing actions. */
  scriptEditingEnabled: boolean;
  applyReleaseCommand: (result: DraftReleaseCommandResult) => void;
}

export class WorkshopWebMcpError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopWebMcpError';
  }
}

type WorkshopToolSuccess = Readonly<{
  schemaVersion: 1;
  ok: true;
  data: unknown;
}>;

type WorkshopToolFailure = Readonly<{
  schemaVersion: 1;
  ok: false;
  error: Readonly<{
    code: string;
    message: string;
    details?: unknown;
  }>;
}>;

function success(data: unknown): WorkshopToolSuccess {
  return { schemaVersion: 1, ok: true, data };
}

function failure(code: string, message: string, details?: unknown): WorkshopToolFailure {
  return details === undefined
    ? { schemaVersion: 1, ok: false, error: { code, message } }
    : { schemaVersion: 1, ok: false, error: { code, message, details } };
}

function safeFailure(error: unknown, fallback: string): WorkshopToolFailure {
  if (error instanceof WorkshopWebMcpError) {
    return failure(error.code, error.message, error.details);
  }
  if (error instanceof WikiAgentKnowledgeClientError) {
    const message = error.code === 'INVALID_REQUEST'
      ? "The Wiki request parameters are invalid. Check the tool parameter descriptions."
      : error.code === 'STALE_RESOURCE'
        ? "The latest Wiki content could not be loaded. Retry later."
        : error.code === 'NOT_AVAILABLE'
          ? "The requested Wiki character or lore is unavailable."
          : "The Wiki is temporarily unavailable. Retry later.";
    return failure(error.code, message);
  }
  if (error instanceof DraftMutationObservationError) {
    return failure(error.code, error.message);
  }
  if (error instanceof DraftStructuralReloadError) {
    return failure(error.code, error.message, {
      committed: true,
      action: 'reload_draft',
    });
  }
  if (error instanceof DraftRevisionConflictError) {
    return failure(
      'DRAFT_REVISION_CHANGED',
      "The draft was updated on another page. Reload the latest version.",
    );
  }
  if (error instanceof DraftMutationRequestError && error.uncertain) {
    return failure(
      'MUTATION_OUTCOME_UNCERTAIN',
      "The action outcome is unconfirmed. Reload the latest state before continuing.",
    );
  }
  if (error instanceof WorkshopAuthoringValidationError) {
    return failure('INVALID_DRAFT_OPERATION', error.message);
  }
  if (error instanceof WorkshopAuthoringApiError) {
    return failure(
      error.status === 403 ? 'DRAFT_PERMISSION_DENIED' : 'DRAFT_OPERATION_FAILED',
      presentWorkshopAuthoringFailure(error, fallback),
    );
  }
  if (error instanceof WorkshopDataError) {
    return failure('DRAFT_READ_FAILED', fallback);
  }
  if (error instanceof DOMException && error.name === 'AbortError') {
    return failure('INVOCATION_ABORTED', "This tool call was cancelled.");
  }
  console.error('[Workshop Draft] WebMCP operation failed.', error);
  return failure('DRAFT_OPERATION_FAILED', fallback);
}

/**
 * Runs a tool's operation and answers with its result or its failure. A
 * defect is answered like a failure, as the catch of a tool body was.
 */
export function safely(
  fallback: string,
  operation: Effect.Effect<unknown, unknown>,
): Promise<WorkshopToolSuccess | WorkshopToolFailure> {
  return runPromise(operation.pipe(
    Effect.map(success),
    Effect.catchDefect(Effect.fail),
    Effect.catch((error) => Effect.succeed(safeFailure(error, fallback))),
  ));
}

export function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw invocationAborted();
}

/** Waits for `read` unless the invocation aborts first, which fails with an `AbortError`. */
export function abortableRead<Value>(
  read: Promise<Value>,
  signal: AbortSignal,
): Effect.Effect<Value, unknown> {
  return Effect.suspend(() => {
    if (signal.aborted) return Effect.fail(invocationAborted());
    return awaitPort(read).pipe(Effect.raceFirst(Effect.callback<never, DOMException>((resume) => {
      const aborted = () => { resume(Effect.fail(invocationAborted())); };
      signal.addEventListener('abort', aborted, { once: true });
      return Effect.sync(() => { signal.removeEventListener('abort', aborted); });
    })));
  });
}

function invocationAborted(): DOMException {
  return new DOMException('The WebMCP invocation was aborted', 'AbortError');
}

export function executeSignal(options: WebMcpExecutionOptions): AbortSignal {
  return options.signal;
}

export function readToolAnnotations() {
  return { readOnlyHint: true, untrustedContentHint: true } as const;
}

export function mutationToolAnnotations() {
  return { readOnlyHint: false } as const;
}

export function publicTarget(target: CurrentDraftSectionTarget) {
  return { kind: target.kind, label: target.label };
}

export function requireCurrentDraftRevision(
  runtime: DraftToolRuntime,
  serverRevision: number,
): number {
  if (serverRevision === runtime.coordinator.getSnapshot().revision) {
    return serverRevision;
  }
  throw new WorkshopWebMcpError(
    'DRAFT_RELOAD_REQUIRED',
    "The server draft revision differs from the current editor. Reload the editor before continuing.",
    { committed: false, action: 'reload_draft' },
  );
}

export function bindingMatches(
  binding: CurrentDraftSectionBinding,
  getCurrentBinding: () => CurrentDraftSectionBinding | null,
): boolean {
  return binding.isCurrent() && getCurrentBinding()?.token === binding.token;
}

export function requireBinding(
  binding: CurrentDraftSectionBinding,
  getCurrentBinding: () => CurrentDraftSectionBinding | null,
): void {
  if (bindingMatches(binding, getCurrentBinding)) return;
  throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
}

export function currentBindingFor(
  runtime: DraftToolRuntime,
  kind: CurrentDraftSectionTarget['kind'],
  identity?: string,
): CurrentDraftSectionBinding | null {
  const binding = runtime.getCurrentBinding();
  if (!binding || !bindingMatches(binding, runtime.getCurrentBinding)) return null;
  if (binding.target.kind !== kind) return null;
  if (
    identity !== undefined
    && 'identity' in binding.target
    && binding.target.identity !== identity
  ) return null;
  return binding;
}

export function liveBindingValue(
  runtime: DraftToolRuntime,
  binding: CurrentDraftSectionBinding,
) {
  const snapshot = runtime.coordinator.getSectionSnapshot(binding.sectionId);
  if (!snapshot) throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
  return {
    revision: runtime.coordinator.getSnapshot().revision,
    value: binding.valueSchema.parse(snapshot.value),
  };
}

export function editorPath(draftId: string, section: DraftEditorSection): string {
  return draftEditorPath(draftId, section);
}

export function entryEditorPath(draftId: string, entryId: string): string {
  const search = new URLSearchParams({ entry: entryId });
  return `${editorPath(draftId, 'entries')}?${search.toString()}`;
}

export function structural<Result extends Readonly<{ revision: number }>>(
  runtime: DraftToolRuntime,
  operation: DraftStructuralOperation,
  expectedRevision: number,
  mutate: (revision: number) => Promise<Result>,
  reloadSectionIds: readonly string[],
): Promise<Result> {
  const current = runtime.getCurrentBinding();
  const sectionId = current && bindingMatches(current, runtime.getCurrentBinding)
    ? current.sectionId
    : runtime.getStructuralAnchor();
  if (!sectionId) {
    throw new WorkshopWebMcpError(
      'CURRENT_SECTION_CHANGED',
      "No editable section is active. Open a draft editor section and retry.",
    );
  }
  return runtime.coordinator.agentStructural({
    sectionId,
    operation,
    expectedRevision,
    mutate,
    reloadSectionIds,
  });
}

export function invalidateRemovedTarget(
  runtime: DraftToolRuntime,
  kind: 'entry' | 'style',
  identity?: string,
): void {
  const binding = runtime.getCurrentBinding();
  if (
    !binding
    || binding.target.kind !== kind
    || (identity !== undefined && binding.target.identity !== identity)
  ) return;
  runtime.invalidateCurrentBinding(binding.token);
  try {
    binding.onTargetRemoved?.();
  } catch (error) {
    // The domain mutation is already committed. Page-local focus cleanup must
    // not turn that success into an unknown write outcome, so it is reported instead.
    reportWorkshopClientFailure(error, { subsystem: 'authoring', operation: 'clear_removed_draft_target' });
  }
}

export { draftStylePathSchemaV1 };
export type { CurrentDraftSectionBinding, CurrentDraftSectionTarget };
