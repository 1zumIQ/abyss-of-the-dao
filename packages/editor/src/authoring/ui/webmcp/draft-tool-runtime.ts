'use client';
import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { failWithRaisedDefects, runPromise } from '@daoyuan/effect-kit/run';
import {
  WikiAgentKnowledgeClientError,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { WebMcpExecutionOptions } from '@daoyuan/webmcp/registration';
import * as z from 'zod';

import {
  workshopAuthoringEntrySummarySchema,
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryOrderingShapeAt,
} from '@daoyuan/domain/entry-content';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { untilAborted } from '@daoyuan/effect-kit/dom';

import {
  presentWorkshopAuthoringFailure,
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
} from '../api/request';
import { declareAuthoringFailure, isAbort, isAuthoringRequestFailure, WorkshopWebMcpError } from '../failures';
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
import type { WorkshopDraftToolApi } from './draft-tool-api';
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

export { WorkshopWebMcpError };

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

/** The answered request behind a failure: what an agent needs to retry it, or to report it. */
function requestDetails(error: unknown): Readonly<Record<string, string | number>> | undefined {
  const failed = isAuthoringRequestFailure(error) || error instanceof WikiAgentKnowledgeClientError
    ? error
    : error instanceof DraftStructuralReloadError && isAuthoringRequestFailure(error.cause) ? error.cause : null;
  if (failed === null) return undefined;
  const { code, status } = failed;
  const failureId = 'failureId' in failed ? failed.failureId : null;
  const retryAfterMilliseconds = 'retryAfterMilliseconds' in failed ? failed.retryAfterMilliseconds : null;
  const details = {
    ...(code === null ? {} : { code }),
    ...(status === null ? {} : { status }),
    ...(failureId === null ? {} : { failureId }),
    ...(retryAfterMilliseconds === null ? {} : { retryAfterMilliseconds }),
  };
  return Object.keys(details).length === 0 ? undefined : details;
}

const WIKI_FAILURE_MESSAGES: Partial<Record<WikiAgentKnowledgeClientError['code'], string>> = {
  INVALID_REQUEST: "The Wiki request parameters are invalid. Check the tool parameter descriptions.",
  STALE_RESOURCE: "The latest Wiki content could not be loaded. Retry later.",
  NOT_AVAILABLE: "The requested Wiki character or lore is unavailable.",
};

function safeFailure(error: unknown, fallback: string): WorkshopToolFailure {
  if (error instanceof WorkshopWebMcpError) {
    return failure(error.code, error.message, error.details);
  }
  const details = requestDetails(error);
  if (error instanceof WikiAgentKnowledgeClientError) {
    return failure(
      error.code,
      WIKI_FAILURE_MESSAGES[error.code] ?? "The Wiki is temporarily unavailable. Retry later.",
      details,
    );
  }
  if (error instanceof DraftMutationObservationError) {
    return failure(error.code, error.message);
  }
  if (error instanceof DraftStructuralReloadError) {
    return failure(error.code, error.message, {
      committed: true,
      action: 'reload_draft',
      ...(details === undefined ? {} : { request: details }),
    });
  }
  if (error instanceof DraftRevisionConflictError) {
    return failure(
      'DRAFT_REVISION_CHANGED',
      "The draft was updated on another page. Reload the latest version.",
      details,
    );
  }
  if (error instanceof DraftMutationRequestError && error.uncertain) {
    return failure(
      'MUTATION_OUTCOME_UNCERTAIN',
      "The action outcome is unconfirmed. Reload the latest state before continuing.",
      details,
    );
  }
  if (error instanceof WorkshopAuthoringValidationError) {
    return failure('INVALID_DRAFT_OPERATION', error.message);
  }
  if (error instanceof WorkshopAuthoringApiError) {
    return failure(
      error.status === 403 ? 'DRAFT_PERMISSION_DENIED' : 'DRAFT_OPERATION_FAILED',
      presentWorkshopAuthoringFailure(error, fallback),
      details,
    );
  }
  if (error instanceof WorkshopDataError) {
    return failure('DRAFT_READ_FAILED', fallback, details);
  }
  if (isAbort(error)) {
    return failure('INVOCATION_ABORTED', "This tool call was cancelled.");
  }
  return failure('DRAFT_OPERATION_FAILED', fallback, details);
}

/** The refusals and failed requests a tool answers by design. Anything else a tool body raises is a bug. */
function declareToolFailure(raised: unknown): Error | undefined {
  return raised instanceof WikiAgentKnowledgeClientError ? raised : declareAuthoringFailure(raised);
}

/**
 * Runs a tool's operation and answers with its result or its failure. Tool
 * bodies refuse by throwing, so the body runs as one port and each raised
 * value is told apart by its class. A bug is answered too, and also raised for
 * the page's reporter.
 */
export function safely(
  fallback: string,
  operation: Effect.Effect<unknown, unknown>,
): Promise<WorkshopToolSuccess | WorkshopToolFailure> {
  return runPromise(portStep(() => runPromise(operation), declareToolFailure).pipe(
    failWithRaisedDefects,
    Effect.match({ onSuccess: success, onFailure: (error) => safeFailure(error, fallback) }),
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
  return untilAborted(awaitPort(read), signal, invocationAborted);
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

export type { CurrentDraftSectionBinding, CurrentDraftSectionTarget };
