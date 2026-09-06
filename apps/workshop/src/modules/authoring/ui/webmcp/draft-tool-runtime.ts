'use client';

import { WikiAgentKnowledgeClientError } from '@daoyuan/catalog/agent-knowledge';
import type { WebMcpExecutionOptions } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import type { AgentKnowledgeSearchPageInput } from '@daoyuan/catalog/agent-knowledge';
import {
  workshopAuthoringEntrySummarySchemaV1,
  type WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain/editor-read-model';
import type { WorkshopAuthorSubmitDraftOutcomeTransportV1 } from '@/modules/validation/domain';
import { draftStylePathSchemaV1 } from '@/modules/content/domain/draft';
import {
  entryIdSchema,
} from '@/modules/content/domain/primitives';
import { WorkshopDataError } from '@/modules/client-data';

import type { getAssets, getStyle, getStyleList } from '../api/assets';
import type { getBasicSection } from '../api/basic';
import type {
  convertEntry,
  createEntry,
  deleteEntry,
  getEntry,
  getEntryList,
  importEntries,
  reorderEntries,
} from '../api/entries';
import type { getEditorShell } from '../api/editor-shell';
import type { getReadmeSection } from '../api/readme';
import type {
  getDraftResolutionPreview,
  getRelationsSection,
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
  createStyle,
  deleteAsset,
  deleteCover,
  deleteStyle,
  renameAsset,
  reorderStyles,
} from '../api/assets';
import { draftEditorPath, type DraftEditorSection } from '../routes';
import {
  DraftMutationObservationError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  type DraftMutationCoordinator,
} from '../state/draft-mutation-coordinator';
import {
  type CurrentDraftSectionBinding,
  type CurrentDraftSectionTarget,
} from './draft-tool-contracts';

export const nonnegativeSafeIntegerSchema = z.number().int().nonnegative().safe();
export const expectedDraftRevisionSchema = nonnegativeSafeIntegerSchema.describe(
  '操作所依据的草稿 revision，可从 inspect_draft（如 view=basic）获取；版本已变化时请重新读取。',
);
export const emptyInputSchema = z.strictObject({});

export const entryCollectionSchema = z.strictObject({
  entries: z.array(workshopAuthoringEntrySummarySchemaV1),
  worldbookOrder: z.array(entryIdSchema),
  regexOrder: z.array(entryIdSchema),
});

export function orderedEntries(value: z.infer<typeof entryCollectionSchema>) {
  const byId = new Map(value.entries.map((entry) => [entry.entryId, entry]));
  const orderedIds = [...value.worldbookOrder, ...value.regexOrder];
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
  convertEntry: typeof convertEntry;
  deleteEntry: typeof deleteEntry;
  reorderEntries: typeof reorderEntries;
  createStyle: typeof createStyle;
  deleteStyle: typeof deleteStyle;
  reorderStyles: typeof reorderStyles;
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
  onSubmitted: (
    outcome: Extract<WorkshopAuthorSubmitDraftOutcomeTransportV1, { outcome: 'submitted' }>,
  ) => void;
}

export class WorkshopWebMcpError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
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
      ? 'Wiki 请求参数不符合要求，请检查工具的参数说明。'
      : error.code === 'STALE_RESOURCE'
        ? '暂时无法读取最新的 Wiki 内容，请稍后重试。'
        : error.code === 'NOT_AVAILABLE'
          ? '请求的 Wiki 人物或设定当前不可用。'
          : 'Wiki 暂时不可用，请稍后重试。';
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
      '草稿已在其它页面更新，请重新读取最新版本。',
    );
  }
  if (error instanceof DraftMutationRequestError && error.uncertain) {
    return failure(
      'MUTATION_OUTCOME_UNCERTAIN',
      '操作结果尚未确认，请重新读取最新状态后再继续。',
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
    return failure('INVOCATION_ABORTED', '这次工具调用已取消。');
  }
  console.error('[Workshop Draft] WebMCP operation failed.', error);
  return failure('DRAFT_OPERATION_FAILED', fallback);
}

export async function safely(
  fallback: string,
  operation: () => Promise<unknown> | unknown,
): Promise<WorkshopToolSuccess | WorkshopToolFailure> {
  try {
    return success(await operation());
  } catch (error) {
    return safeFailure(error, fallback);
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw new DOMException('The WebMCP invocation was aborted', 'AbortError');
}

export async function abortableRead<Value>(
  read: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  throwIfAborted(signal);
  return new Promise<Value>((resolve, reject) => {
    const aborted = () => reject(
      new DOMException('The WebMCP invocation was aborted', 'AbortError'),
    );
    signal.addEventListener('abort', aborted, { once: true });
    void read.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', aborted);
    });
  });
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
    '服务器草稿版本与当前编辑器不一致，请重新载入编辑器后再继续。',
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

export function styleEditorPath(draftId: string, path: string): string {
  const search = new URLSearchParams({ style: path });
  return `${editorPath(draftId, 'assets')}?${search.toString()}`;
}

export function structural<Result extends Readonly<{ revision: number }>>(
  runtime: DraftToolRuntime,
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
      '当前没有可操作的编辑分区，请打开草稿的编辑分区后再试。',
    );
  }
  return runtime.coordinator.agentStructural({
    sectionId,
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
  } catch {
    // The domain mutation is already committed. Page-local focus cleanup must
    // not turn that success into an unknown write outcome.
  }
}

export { draftStylePathSchemaV1 };
export type { CurrentDraftSectionBinding, CurrentDraftSectionTarget };
