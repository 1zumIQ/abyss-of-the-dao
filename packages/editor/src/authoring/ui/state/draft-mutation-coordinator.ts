'use client';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { translate } from '@daoyuan/i18n/core';
import { messages } from '../messages';

import {
  DraftMutationObservationError,
  DraftStructuralReloadError,
  DraftRevisionConflictError,
  DraftMutationRequestError,
  getWorkshopAuthoringFailureDetails,
  type DraftSaveMessage,
} from '../failures';

export {
  DraftMutationObservationError,
  DraftStructuralReloadError,
  DraftRevisionConflictError,
  DraftMutationRequestError,
} from '../failures';

type DraftMessageKey = keyof typeof messages.en;

export type DraftSaveState =
  | 'clean'
  | 'dirty'
  | 'saving'
  | 'reconciling'
  | 'conflict'
  | 'error';

export type DraftSectionRead<Value> = Readonly<{
  revision: number;
  value: Value;
}>;

export type DraftSectionSaveResult = Readonly<{
  revision: number;
  changed: boolean;
}>;

export type DraftSectionAdapter<Value> = Readonly<{
  load: () => Promise<DraftSectionRead<Value>>;
  save: (
    value: Value,
    expectedRevision: number,
  ) => Promise<DraftSectionSaveResult>;
  equal?: (left: Value, right: Value) => boolean;
}>;

export type DraftStructuralMutationResult = Readonly<{
  revision: number;
}>;

/**
 * Recognizes, in a fresh read of the mutating section taken after a lost
 * response, the committed outcome of exactly this command. Returns the result
 * a successful response would have carried, or null when the read's changes
 * cannot be attributed to the command.
 */
export type DraftCommittedOutcomeMatcher<Value = unknown> = (
  read: DraftSectionRead<Value>,
  before: DraftSectionRead<Value>,
) => DraftStructuralMutationResult | null;

type DraftDirtyOrigin = 'human' | 'agent';

export type DraftStructuralOperation =
  | 'validate_draft'
  | 'submit_draft'
  | 'attach_image'
  | 'rename_draft_asset'
  | 'delete_draft_asset'
  | 'delete_draft_cover'
  | 'create_draft_entry'
  | 'import_draft_entries'
  | 'attach_entry_content'
  | 'update_entry_metadata'
  | 'convert_draft_entry'
  | 'reorder_draft_entries'
  | 'delete_draft_entry'
  | 'delete_draft_entries'
  | 'disable_draft_entry_recursion'
  | 'create_draft_style'
  | 'delete_draft_style'
  | 'save_draft_relations'
  | 'save_opening_presets';

export type DraftDiagnosticOperation = DraftStructuralOperation | 'draft_save';

export type DraftSectionSnapshot<Value = unknown> = Readonly<{
  value: Value;
  generation: number;
  savedGeneration: number;
  state: DraftSaveState;
  message: DraftSaveMessage | null;
  code?: string | null;
  failureId?: string | null;
  operation?: DraftDiagnosticOperation | null;
  /** Where the failed request stopped, its HTTP status and known state outcome. */
  stage?: string | null;
  httpStatus?: number | null;
  outcome?: string | null;
  /** The failed request these diagnostics describe; a surface can send it on request. */
  failure?: unknown;
  dirtyOrigin?: DraftDirtyOrigin;
}>;

export type DraftAgentReplaceAndFlushInput<Value> = Readonly<{
  sectionId: string;
  expectedGeneration: number;
  expectedRevision: number;
  value: Value;
  isBindingCurrent: () => boolean;
}>;

export type DraftAgentReplaceAndFlushResult = Readonly<{
  revision: number;
  generation: number;
  savedGeneration: number;
  state: DraftSaveState;
}>;

export type DraftAgentStructuralInput<Result extends DraftStructuralMutationResult> = Readonly<{
  sectionId: string;
  operation: DraftStructuralOperation;
  expectedRevision: number;
  mutate: (expectedRevision: number) => Promise<Result>;
  reloadSectionIds: readonly string[];
}>;

type DraftStructuralExecution<Result extends DraftStructuralMutationResult> = Readonly<{
  result: Result;
  reloadFailed: boolean;
}>;

export type DraftCoordinatorSnapshot = Readonly<{
  revision: number;
  blocked: boolean;
  activeSection: string | null;
  sections: Readonly<Record<string, DraftSectionSnapshot>>;
}>;

type MutableSection = {
  adapter: DraftSectionAdapter<unknown>;
  value: unknown;
  /** The last value this tab read or saved; unsaved local edits are measured from it. */
  acknowledgedValue: unknown;
  generation: number;
  savedGeneration: number;
  state: DraftSaveState;
  message: DraftSaveMessage | null;
  code?: string | null;
  failureId?: string | null;
  operation?: DraftDiagnosticOperation | null;
  /** Where the failed request stopped, its HTTP status and known state outcome. */
  stage?: string | null;
  httpStatus?: number | null;
  outcome?: string | null;
  failure?: unknown;
  dirtyOrigin?: DraftDirtyOrigin;
};

/** Clears the visible failure diagnostics, optionally naming the operation in flight. */
function resetDiagnostics(
  section: MutableSection,
  operation: DraftDiagnosticOperation | null = null,
): void {
  section.message = null;
  section.code = null;
  section.failureId = null;
  section.stage = null;
  section.httpStatus = null;
  section.outcome = null;
  delete section.failure;
  section.operation = operation;
}

/** Records the copyable facts of a failure and the failure itself. */
/**
 * Rejections the coordinator published before raising them: a section error
 * or a blocked Draft, which the save status shows with its recovery. Marked
 * when published, so a later edit to the section cannot change the answer.
 */
const shownSaveFailures = new WeakSet<object>();

function shown<Failure>(error: Failure): Failure {
  if (typeof error === 'object' && error !== null) shownSaveFailures.add(error);
  return error;
}

/** Whether the coordinator showed this rejection, or the failure it wraps, as it raised it. */
export function saveFailureShown(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return shownSaveFailures.has(error)
    || (error instanceof Error && typeof error.cause === 'object' && error.cause !== null && shownSaveFailures.has(error.cause));
}

function recordFailure(section: MutableSection, error: unknown): void {
  Object.assign(section, getWorkshopAuthoringFailureDetails(error));
  section.failure = error;
}

function defaultEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  try {
    return canonicalJsonEquals(left, right);
  } catch {
    return false;
  }
}

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Replays unsaved local edits onto a fresher read. A field the author changed
 * since the acknowledged value keeps its local value; every other field takes
 * the fresh read. Arrays are replaced whole.
 */
function rebaseLocalEdits(acknowledged: unknown, local: unknown, fresh: unknown): unknown {
  if (Object.is(local, acknowledged)) return fresh;
  if (!isPlainRecord(acknowledged) || !isPlainRecord(local) || !isPlainRecord(fresh)) {
    return defaultEqual(local, acknowledged) ? fresh : local;
  }
  const rebased: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(fresh), ...Object.keys(local)])) {
    const value = rebaseLocalEdits(acknowledged[key], local[key], fresh[key]);
    if (value !== undefined) rebased[key] = value;
  }
  return rebased;
}

/**
 * Coordinates every revision-bearing Draft mutation through one FIFO queue.
 * Section values stay local so the browser never transfers an entire Draft.
 */
export class DraftMutationCoordinator {
  readonly #draftId: string;
  readonly #listeners = new Set<() => void>();
  readonly #sectionListeners = new Map<string, Set<() => void>>();
  readonly #sections = new Map<string, MutableSection>();
  readonly #mountedSectionIds = new Set<string>();
  readonly #pendingFlushes = new Map<string, Promise<void>>();
  #revision: number;
  #blocked = false;
  #activeSection: string | null = null;
  #tail: Promise<void> = Promise.resolve();
  #snapshot: DraftCoordinatorSnapshot;

  constructor(input: Readonly<{ draftId: string; revision: number }>) {
    this.#draftId = input.draftId;
    this.#revision = input.revision;
    this.#snapshot = this.#createSnapshot();
  }

  get draftId(): string {
    return this.#draftId;
  }

  getSnapshot = (): DraftCoordinatorSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSectionSnapshot = <Value>(
    sectionId: string,
  ): DraftSectionSnapshot<Value> | undefined => (
    this.#snapshot.sections[sectionId] as DraftSectionSnapshot<Value> | undefined
  );

  subscribeSection = (
    sectionId: string,
    listener: () => void,
  ): (() => void) => {
    const listeners = this.#sectionListeners.get(sectionId) ?? new Set<() => void>();
    listeners.add(listener);
    this.#sectionListeners.set(sectionId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#sectionListeners.delete(sectionId);
    };
  };

  register<Value>(
    sectionId: string,
    read: DraftSectionRead<Value>,
    adapter: DraftSectionAdapter<Value>,
  ): void {
    this.#mountedSectionIds.add(sectionId);
    const current = this.#sections.get(sectionId);
    if (current) {
      current.adapter = adapter as DraftSectionAdapter<unknown>;
      if (current.generation === current.savedGeneration && read.revision >= this.#revision) {
        current.value = read.value;
        current.acknowledgedValue = read.value;
        current.state = 'clean';
        resetDiagnostics(current);
        delete current.dirtyOrigin;
        this.#revision = read.revision;
      }
      this.#publish();
      return;
    }

    const stale = read.revision < this.#revision;
    this.#revision = Math.max(this.#revision, read.revision);
    this.#sections.set(sectionId, {
      adapter: adapter as DraftSectionAdapter<unknown>,
      value: read.value,
      acknowledgedValue: read.value,
      generation: 0,
      savedGeneration: 0,
      state: 'clean',
      message: null,
    });
    if (stale) {
      // A prefetched page or an independent shell read can be newer than
      // this section. Never pair old content with the newer write revision.
      this.#block(sectionId, 'draftsave.olderDraft');
    } else {
      this.#publish();
    }
  }

  unregister(sectionId: string): void {
    this.#mountedSectionIds.delete(sectionId);
    const section = this.#sections.get(sectionId);
    if (!section || section.generation !== section.savedGeneration) return;
    this.#sections.delete(sectionId);
    this.#publish();
  }

  read<Value>(sectionId: string): DraftSectionSnapshot<Value> {
    this.#requireSection(sectionId);
    return this.getSectionSnapshot<Value>(sectionId)!;
  }

  update<Value>(sectionId: string, value: Value): void {
    const section = this.#requireSection(sectionId);
    section.value = value;
    section.generation += 1;
    section.dirtyOrigin = 'human';
    if (this.#blocked) {
      section.state = 'conflict';
      section.message = { messageKey: 'draftsave.reloadRequired' };
    } else {
      section.state = 'dirty';
      resetDiagnostics(section);
    }
    this.#publish();
  }

  async agentReplaceAndFlush<Value>(
    input: DraftAgentReplaceAndFlushInput<Value>,
  ): Promise<DraftAgentReplaceAndFlushResult> {
    return this.#enqueue(async () => {
      const section = this.#sections.get(input.sectionId);
      if (
        !this.#bindingIsCurrent(input.isBindingCurrent)
        || !this.#mountedSectionIds.has(input.sectionId)
        || !section
      ) {
        throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
      }
      if (this.#blocked) throw shown(new DraftRevisionConflictError());
      if (this.#revision !== input.expectedRevision) {
        throw new DraftMutationObservationError('DRAFT_REVISION_CHANGED');
      }
      if (section.generation !== input.expectedGeneration) {
        throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
      }

      // Observation checks and the local replacement are one synchronous step.
      // The first await happens inside the existing adapter-backed flush loop.
      section.value = input.value;
      section.generation += 1;
      section.dirtyOrigin = 'agent';
      section.state = 'dirty';
      resetDiagnostics(section);
      this.#publish();
      await this.#flushNow(input.sectionId);

      const saved = this.#requireSection(input.sectionId);
      return Object.freeze({
        revision: this.#revision,
        generation: saved.generation,
        savedGeneration: saved.savedGeneration,
        state: saved.state,
      });
    });
  }

  async flush(sectionId: string): Promise<void> {
    const pending = this.#pendingFlushes.get(sectionId);
    if (pending) return pending;

    const flushing = this.#enqueue(async () => this.#flushNow(sectionId));
    this.#pendingFlushes.set(sectionId, flushing);
    void flushing.finally(() => {
      if (this.#pendingFlushes.get(sectionId) === flushing) {
        this.#pendingFlushes.delete(sectionId);
      }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- this chain only forgets the pending flush; its caller receives the same rejection through the returned promise
    }).catch(() => undefined);
    return flushing;
  }

  async structural<Value = unknown>(
    sectionId: string,
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
    reloadSectionIds: readonly string[] = [sectionId],
    matchCommitted?: DraftCommittedOutcomeMatcher<Value>,
  ): Promise<void> {
    await this.flush(sectionId);
    await this.#enqueue(() => this.#structuralNow(
      sectionId,
      mutate,
      reloadSectionIds,
      operation,
      matchCommitted as DraftCommittedOutcomeMatcher | undefined,
    ));
  }

  async agentStructural<Result extends DraftStructuralMutationResult>(
    input: DraftAgentStructuralInput<Result>,
  ): Promise<Result> {
    return this.#enqueue(async () => {
      if (this.#blocked) throw shown(new DraftRevisionConflictError());
      if (!this.#mountedSectionIds.has(input.sectionId)) {
        throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
      }
      if (this.#revision !== input.expectedRevision) {
        throw new DraftMutationObservationError('DRAFT_REVISION_CHANGED');
      }
      if ([...this.#sections.values()].some((section) => (
        section.dirtyOrigin === 'agent'
        && section.savedGeneration < section.generation
      ))) {
        // An Agent replacement is installed locally before its immediate CAS.
        // If that CAS failed with a known error, a later structural command must
        // not validate or freeze the older persisted Draft behind the local value.
        throw new DraftMutationObservationError('DRAFT_SAVE_PENDING');
      }
      await this.#flushHumanDirtySections();
      if (!this.#mountedSectionIds.has(input.sectionId)) {
        throw new DraftMutationObservationError('CURRENT_SECTION_CHANGED');
      }
      const execution = await this.#structuralNow(
        input.sectionId,
        input.mutate,
        input.reloadSectionIds,
        input.operation,
      );
      if (execution.reloadFailed) throw new DraftStructuralReloadError();
      return execution.result;
    });
  }

  shouldWarnBeforeUnload(): boolean {
    if (this.#blocked) return true;
    return [...this.#sections.values()].some((section) => (
      section.generation !== section.savedGeneration
      || section.state === 'saving'
      || section.state === 'reconciling'
    ));
  }

  async #flushNow(sectionId: string): Promise<void> {
    const section = this.#requireSection(sectionId);
    if (this.#blocked) throw shown(new DraftRevisionConflictError());

    while (section.savedGeneration < section.generation) {
      const sentGeneration = section.generation;
      const sentValue = section.value;
      section.state = 'saving';
      resetDiagnostics(section, 'draft_save');
      this.#activeSection = sectionId;
      this.#publish();

      try {
        const result = await section.adapter.save(sentValue, this.#revision);
        this.#acceptRevision(result.revision, sectionId);
        section.savedGeneration = sentGeneration;
        section.acknowledgedValue = sentValue;
        if (section.generation === sentGeneration) delete section.dirtyOrigin;
      } catch (error) {
        recordFailure(section, error);
        if (error instanceof DraftRevisionConflictError) {
          return this.#conflict(sectionId, 'presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe');
        }
        if (error instanceof DraftMutationRequestError && error.uncertain) {
          const matched = await this.#reconcileUncertain(
            sectionId,
            sentValue,
            sentGeneration,
          );
          if (matched) continue;
          return;
        }
        section.state = 'error';
        section.message = { error };
        this.#publish();
        throw shown(error);
      } finally {
        this.#activeSection = null;
      }
    }

    // With no pending changes, flush does not retry a failed operation; preserve its error state.
    // An ordinary save retry must not present an unresolved operation failure as saved.
    if (section.state !== 'error') {
      section.state = 'clean';
      resetDiagnostics(section);
      delete section.dirtyOrigin;
    }
    this.#publish();
  }

  async #reconcileUncertain(
    sectionId: string,
    sentValue: unknown,
    sentGeneration: number,
  ): Promise<boolean> {
    const section = this.#requireSection(sectionId);
    section.state = 'reconciling';
    section.message = { messageKey: 'draftsave.confirmingSave' };
    this.#publish();
    try {
      const loaded = await section.adapter.load();
      if (loaded.revision < this.#revision) {
        this.#conflict(sectionId, 'draftsave.saveUnconfirmed');
        return false;
      }
      const equal = section.adapter.equal ?? defaultEqual;
      if (!equal(loaded.value, sentValue)) {
        this.#conflict(sectionId, 'draftsave.contentChanged');
        return false;
      }
      this.#revision = loaded.revision;
      section.savedGeneration = sentGeneration;
      section.acknowledgedValue = loaded.value;
      if (section.generation === sentGeneration) delete section.dirtyOrigin;
      section.state = section.generation === sentGeneration ? 'clean' : 'dirty';
      resetDiagnostics(section);
      this.#publish();
      return true;
    } catch {
      this.#conflict(sectionId, 'draftsave.saveUnconfirmed');
      return false;
    }
  }

  async #reconcileUncertainStructural<Result extends DraftStructuralMutationResult>(
    sectionId: string,
    revisionBeforeMutation: number,
    valueBeforeMutation: unknown,
    matchCommitted?: (
      read: DraftSectionRead<unknown>,
      before: DraftSectionRead<unknown>,
    ) => Result | null,
  ): Promise<Result | null> {
    const section = this.#requireSection(sectionId);
    section.state = 'reconciling';
    section.message = { messageKey: 'draftsave.confirmingAction' };
    this.#publish();
    try {
      const loaded = await section.adapter.load();
      const equal = section.adapter.equal ?? defaultEqual;
      if (
        loaded.revision === revisionBeforeMutation
        && equal(loaded.value, valueBeforeMutation)
      ) {
        section.state = section.generation === section.savedGeneration ? 'clean' : 'dirty';
        if (section.state === 'clean') delete section.dirtyOrigin;
        section.message = null;
        this.#publish();
        return null;
      }
      const committed = matchCommitted?.(
        loaded,
        { revision: revisionBeforeMutation, value: valueBeforeMutation },
      ) ?? null;
      if (committed !== null) {
        // The read carries this command's committed outcome: accept its result
        // and the read as the reload a delivered response would have started.
        this.#acceptRevision(committed.revision, sectionId);
        this.#acceptRevision(loaded.revision, sectionId);
        if (section.generation === section.savedGeneration) {
          section.value = loaded.value;
          delete section.dirtyOrigin;
        } else {
          section.value = rebaseLocalEdits(section.acknowledgedValue, section.value, loaded.value);
        }
        section.acknowledgedValue = loaded.value;
        section.state = section.generation === section.savedGeneration ? 'clean' : 'dirty';
        resetDiagnostics(section);
        this.#publish();
        return committed;
      }
      this.#conflict(sectionId, 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState');
    } catch (reconcileError) {
      if (reconcileError instanceof DraftRevisionConflictError) throw reconcileError;
      this.#conflict(sectionId, 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState');
    }
  }

  #acceptRevision(revision: number, sectionId: string): void {
    if (!Number.isSafeInteger(revision) || revision < this.#revision) {
      this.#conflict(sectionId, 'draftsave.latestDraftUnconfirmed');
      throw new DraftRevisionConflictError("The server returned an invalid draft revision");
    }
    this.#revision = revision;
    this.#publish();
  }

  async #flushHumanDirtySections(): Promise<void> {
    while (true) {
      const next = [...this.#sections].find(([, section]) => (
        section.dirtyOrigin === 'human'
        && section.savedGeneration < section.generation
      ));
      if (!next) return;
      await this.#flushNow(next[0]);
    }
  }

  async #structuralNow<Result extends DraftStructuralMutationResult>(
    sectionId: string,
    mutate: (expectedRevision: number) => Promise<Result>,
    reloadSectionIds: readonly string[],
    operation: DraftStructuralOperation,
    matchCommitted?: (
      read: DraftSectionRead<unknown>,
      before: DraftSectionRead<unknown>,
    ) => Result | null,
  ): Promise<DraftStructuralExecution<Result>> {
    if (this.#blocked) throw shown(new DraftRevisionConflictError());
    const section = this.#requireSection(sectionId);
    section.state = 'saving';
    resetDiagnostics(section, operation);
    this.#activeSection = sectionId;
    this.#publish();

    const revisionBeforeMutation = this.#revision;
    const valueBeforeMutation = section.value;
    try {
      const result = await mutate(this.#revision);
      this.#acceptRevision(result.revision, sectionId);
      for (const reloadId of new Set(reloadSectionIds)) {
        if (!this.#mountedSectionIds.has(reloadId)) continue;
        const reloadSection = this.#sections.get(reloadId);
        if (!reloadSection) continue;
        reloadSection.state = 'reconciling';
        this.#publish();
        try {
          const loaded = await reloadSection.adapter.load();
          this.#acceptRevision(loaded.revision, reloadId);
          if (reloadSection.generation === reloadSection.savedGeneration) {
            reloadSection.value = loaded.value;
            delete reloadSection.dirtyOrigin;
          } else {
            // The next save pairs this value with the mutation's revision, so
            // the edits made meanwhile must not carry fields from before it.
            reloadSection.value = rebaseLocalEdits(
              reloadSection.acknowledgedValue,
              reloadSection.value,
              loaded.value,
            );
          }
          reloadSection.acknowledgedValue = loaded.value;
          reloadSection.state = reloadSection.generation === reloadSection.savedGeneration
            ? 'clean'
            : 'dirty';
        } catch (reloadError) {
          recordFailure(reloadSection, reloadError);
          reloadSection.operation = operation;
          // The mutation committed; only its refresh failed.
          reloadSection.outcome = 'committed';
          // The mutation revision has already been accepted. Even an invalid
          // refresh revision cannot undo that acknowledgement.
          this.#block(reloadId, 'failure.reloadAfterCommit');
          return { result, reloadFailed: true };
        }
      }
      section.state = section.generation === section.savedGeneration ? 'clean' : 'dirty';
      if (section.state === 'clean') delete section.dirtyOrigin;
      resetDiagnostics(section);
      this.#publish();
      return { result, reloadFailed: false };
    } catch (error) {
      recordFailure(section, error);
      if (error instanceof DraftRevisionConflictError) {
        this.#conflict(sectionId, 'presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe');
      }
      if (error instanceof DraftMutationRequestError && error.uncertain) {
        const committed = await this.#reconcileUncertainStructural(
          sectionId,
          revisionBeforeMutation,
          valueBeforeMutation,
          matchCommitted,
        );
        if (committed !== null) return { result: committed, reloadFailed: false };
      }
      section.state = section.generation === section.savedGeneration ? 'error' : 'dirty';
      if (section.state === 'error') delete section.dirtyOrigin;
      section.message = { error };
      this.#publish();
      // Unsaved edits keep the section dirty, which does not show the failure.
      throw section.state === 'error' ? shown(error) : error;
    } finally {
      this.#activeSection = null;
      this.#publish();
    }
  }

  #conflict(sectionId: string, messageKey: DraftMessageKey): never {
    this.#block(sectionId, messageKey);
    throw shown(new DraftRevisionConflictError(translate(messages, 'en', messageKey), this.#requireSection(sectionId).failureId));
  }

  #block(sectionId: string, messageKey: DraftMessageKey): void {
    this.#blocked = true;
    for (const [id, section] of this.#sections) {
      section.state = 'conflict';
      if (id !== sectionId) resetDiagnostics(section);
      section.message = { messageKey: id === sectionId ? messageKey : 'draftsave.autosavePaused' };
    }
    this.#publish();
  }

  #enqueue<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = this.#tail.then(operation, operation);
    // The caller receives the outcome through `result`; the tail only orders the next operation.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the queue continues after a failed operation, whose rejection its own caller already holds
    this.#tail = result.then(() => undefined, () => undefined);
    return result;
  }

  #bindingIsCurrent(check: () => boolean): boolean {
    try {
      return check();
    } catch {
      return false;
    }
  }

  #requireSection(sectionId: string): MutableSection {
    const section = this.#sections.get(sectionId);
    if (!section) throw new Error(`Draft section is not registered: ${sectionId}`);
    return section;
  }

  #createSnapshot(): DraftCoordinatorSnapshot {
    const previousSections = this.#snapshot?.sections;
    return Object.freeze({
      revision: this.#revision,
      blocked: this.#blocked,
      activeSection: this.#activeSection,
      sections: Object.freeze(Object.fromEntries(
        [...this.#sections].map(([sectionId, section]) => {
          const previous = previousSections?.[sectionId];
          if (
            previous
            && Object.is(previous.value, section.value)
            && previous.generation === section.generation
            && previous.savedGeneration === section.savedGeneration
            && previous.state === section.state
            && previous.message === section.message
            && previous.code === section.code
            && previous.failureId === section.failureId
            && previous.operation === section.operation
            && (previous.stage ?? null) === (section.stage ?? null)
            && (previous.httpStatus ?? null) === (section.httpStatus ?? null)
            && (previous.outcome ?? null) === (section.outcome ?? null)
            && previous.failure === section.failure
            && previous.dirtyOrigin === section.dirtyOrigin
          ) {
            return [sectionId, previous];
          }
          return [sectionId, Object.freeze({
            value: section.value,
            generation: section.generation,
            savedGeneration: section.savedGeneration,
            state: section.state,
            message: section.message,
            code: section.code,
            failureId: section.failureId,
            ...(section.operation == null
              ? {}
              : { operation: section.operation }),
            ...(section.stage == null ? {} : { stage: section.stage }),
            ...(section.httpStatus == null ? {} : { httpStatus: section.httpStatus }),
            ...(section.outcome == null ? {} : { outcome: section.outcome }),
            ...(section.failure === undefined ? {} : { failure: section.failure }),
            ...(section.dirtyOrigin === undefined
              ? {}
              : { dirtyOrigin: section.dirtyOrigin }),
          })];
        }),
      )),
    });
  }

  #publish(): void {
    const previous = this.#snapshot;
    this.#snapshot = this.#createSnapshot();
    this.#listeners.forEach((listener) => listener());
    const sectionIds = new Set([
      ...Object.keys(previous.sections),
      ...Object.keys(this.#snapshot.sections),
    ]);
    for (const sectionId of sectionIds) {
      if (previous.sections[sectionId] === this.#snapshot.sections[sectionId]) continue;
      this.#sectionListeners.get(sectionId)?.forEach((listener) => listener());
    }
  }
}
