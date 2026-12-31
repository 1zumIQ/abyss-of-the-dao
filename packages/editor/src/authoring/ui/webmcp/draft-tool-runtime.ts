'use client';
import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { failWithRaisedDefects, runPromise } from '@daoyuan/effect-kit/run';
import {
  WikiAgentKnowledgeClientError,
} from '@daoyuan/publishing/agent-knowledge/client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import { createWebMcpTool, type CreateWebMcpToolOptions } from '@daoyuan/webmcp/tool';
import * as z from 'zod';

import { savedAuthoringDraftSchemaV1 } from '@daoyuan/editor/domain/contracts';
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
import { declareAuthoringFailure, invocationAborted, isAbort, isAuthoringRequestFailure, WorkshopWebMcpError } from '../failures';
import { draftEditorPath, type DraftEditorSection } from '../routes';
import type { DraftReleaseCommandResult } from '../state/release-command';
import {
  DraftMutationObservationError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  type DraftMutationCoordinator,
  type DraftReloadSections,
  type DraftStructuralOperation,
} from '../state/draft-mutation-coordinator';
import type { WorkshopDraftToolApi } from './draft-tool-api';
import {
  type CurrentDraftSectionBinding,
  type CurrentDraftSectionTarget,
  type WorkshopDraftWebMcpValues,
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

/** What every Draft tool works on. It stays the same while the Draft page is open. */
export interface DraftToolRuntime {
  api: WorkshopDraftToolApi;
  coordinator: DraftMutationCoordinator;
  draftId: string;
  getEditor: () => WorkshopAuthoringEditorReadModelV1;
  getCurrentBinding: () => CurrentDraftSectionBinding | null;
  getStructuralAnchor: () => string | null;
  invalidateCurrentBinding: (token: string) => void;
  applyReleaseCommand: (result: DraftReleaseCommandResult) => void;
}

/** What the Draft's state and the author's permissions let an agent change now. */
export type DraftToolAccess = Readonly<{
  canEdit: boolean;
  canValidate: boolean;
  canSubmit: boolean;
  /** Editor availability of script creation, import and editing actions. */
  scriptEditingEnabled: boolean;
}>;

export { WorkshopWebMcpError };

const toolFailureSchema = z.object({
  schemaVersion: z.literal(1),
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional().describe("What failed, and how to recover where that is known."),
  }),
});
type WorkshopToolFailure = Readonly<z.output<typeof toolFailureSchema>>;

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
  // A Draft that could not confirm its own request is blocked by a conflict that keeps the request as its cause.
  const request = error instanceof DraftRevisionConflictError ? error.cause : error;
  if (request instanceof DraftMutationRequestError && request.uncertain) {
    return failure(
      'MUTATION_OUTCOME_UNCERTAIN',
      "The action outcome is unconfirmed. Reload the latest state before continuing.",
      { committed: 'unknown', action: 'reload_draft', ...requestDetails(request) },
    );
  }
  if (error instanceof DraftRevisionConflictError) {
    return failure(
      'DRAFT_REVISION_CHANGED',
      "The draft was updated on another page. Reload the latest version.",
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

type DraftToolOptions<Input extends z.ZodType, Data extends z.ZodType> =
  & Omit<CreateWebMcpToolOptions<Input, z.ZodType>, 'outputSchema' | 'output' | 'execute'>
  & Readonly<{
    output?: WebMcpTool['output'];
    /** What the tool answers when it succeeds. */
    dataSchema: Data;
    /** The message of a failure that names no cause of its own. */
    failureMessage: string;
    run: (input: z.output<Input>, signal: AbortSignal) => Effect.Effect<z.output<Data>, unknown>;
  }>;

/**
 * A Draft tool, which answers with its result or its failure. Tool bodies
 * refuse by throwing, so the body runs as one port and each raised value is
 * told apart by its class. A bug is answered too, and also raised for the
 * page's reporter. Results carry what authors wrote unless a tool says not.
 */
export function createDraftTool<Input extends z.ZodType, Data extends z.ZodType>({
  dataSchema,
  failureMessage,
  run,
  ...tool
}: DraftToolOptions<Input, Data>): WebMcpTool {
  return createWebMcpTool({
    output: 'untrusted',
    ...tool,
    outputSchema: z.discriminatedUnion('ok', [
      z.object({ schemaVersion: z.literal(1), ok: z.literal(true), data: dataSchema }),
      toolFailureSchema,
    ]),
    execute: (input, { signal }) => runPromise(portStep(() => runPromise(run(input, signal)), declareToolFailure).pipe(
      failWithRaisedDefects,
      Effect.match({
        onSuccess: (data) => ({ schemaVersion: 1 as const, ok: true as const, data }),
        onFailure: (error) => safeFailure(error, failureMessage),
      }),
    )),
  });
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

/** The Draft revision a result was read at or saved as. */
export const draftRevisionSchema = savedAuthoringDraftSchemaV1.shape.revision;

/** What some actions that change the saved Draft answer, with the fields they add. */
export function savedChange<const Action extends string, Extra extends z.ZodRawShape>(actions: readonly Action[], extra: Extra) {
  return z.object({
    action: z.literal(actions),
    revision: draftRevisionSchema,
    changed: savedAuthoringDraftSchemaV1.shape.changed,
    editorPath: z.string(),
    ...extra,
  });
}

export const publicTargetSchema = z.object({
  kind: z.enum(['basic', 'relations', 'readme', 'entry', 'style'] satisfies CurrentDraftSectionTarget['kind'][]),
  label: z.string(),
});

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

/** Where a page starts, and the Draft revision that all pages of one read share. */
export const draftPageSchema = z.strictObject({ revision: draftRevisionSchema, offset: nonnegativeSafeIntegerSchema });

/** The revision a page was read at, which is the one its first page had. */
export function requireDraftPageRevision(
  runtime: DraftToolRuntime,
  serverRevision: number,
  page: z.output<typeof draftPageSchema> | undefined,
): number {
  const revision = requireCurrentDraftRevision(runtime, serverRevision);
  if (!page || page.revision === revision) return revision;
  throw new WorkshopWebMcpError(
    'ENTRY_PAGES_CHANGED',
    "The draft was saved after the first page, so this page would not belong to the same revision. Read again without page.",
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

export function currentBindingFor<Kind extends CurrentDraftSectionTarget['kind']>(
  runtime: DraftToolRuntime,
  kind: Kind,
  identity?: string,
): CurrentDraftSectionBinding<WorkshopDraftWebMcpValues[Kind]> | null {
  const binding = runtime.getCurrentBinding();
  if (!binding || !bindingMatches(binding, runtime.getCurrentBinding)) return null;
  if (binding.target.kind !== kind) return null;
  if (
    identity !== undefined
    && 'identity' in binding.target
    && binding.target.identity !== identity
  ) return null;
  // Every section binds the value schema of its kind.
  return binding as CurrentDraftSectionBinding<WorkshopDraftWebMcpValues[Kind]>;
}

export function liveBindingValue<Value>(
  runtime: DraftToolRuntime,
  binding: CurrentDraftSectionBinding<Value>,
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

/** The section that holds the open editor of an entry. */
export function entrySectionId(entryId: string): string {
  return `entry:${entryId}`;
}

export function structural<Result extends Readonly<{ revision: number }>>(
  runtime: DraftToolRuntime,
  operation: DraftStructuralOperation,
  expectedRevision: number,
  mutate: (revision: number) => Promise<Result>,
  reloadSectionIds: DraftReloadSections,
  signal: AbortSignal,
  overwrites?: (sectionId: string) => boolean,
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
    signal,
    overwrites,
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
