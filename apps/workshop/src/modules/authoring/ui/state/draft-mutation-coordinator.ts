'use client';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  DraftMutationObservationError,
  DraftStructuralReloadError,
  DraftRevisionConflictError,
  DraftMutationRequestError,
  getWorkshopAuthoringFailureDetails,
  presentWorkshopAuthoringFailure as presentDraftMutationFailure,
} from '../failures';

export {
  DraftMutationObservationError,
  DraftStructuralReloadError,
  DraftRevisionConflictError,
  DraftMutationRequestError,
  presentWorkshopAuthoringFailure as presentDraftMutationFailure,
} from '../failures';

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

export type DraftDirtyOrigin = 'human' | 'agent';

export type DraftSectionSnapshot<Value = unknown> = Readonly<{
  value: Value;
  generation: number;
  savedGeneration: number;
  state: DraftSaveState;
  message: string | null;
  code?: string | null;
  failureId?: string | null;
  operation?: string | null;
  dirtyOrigin?: DraftDirtyOrigin;
}>;

export type { DraftMutationObservationErrorCode } from '../failures';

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
  generation: number;
  savedGeneration: number;
  state: DraftSaveState;
  message: string | null;
  code?: string | null;
  failureId?: string | null;
  operation?: string | null;
  dirtyOrigin?: DraftDirtyOrigin;
};

function defaultEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  try {
    return canonicalizeJson(left) === canonicalizeJson(right);
  } catch {
    return false;
  }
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
        current.state = 'clean';
        current.message = null;
        current.code = null;
        current.failureId = null;
        current.operation = null;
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
      generation: 0,
      savedGeneration: 0,
      state: 'clean',
      message: null,
    });
    if (stale) {
      // A prefetched page or an independent shell read can be newer than
      // this section. Never pair old content with the newer write revision.
      this.#block(sectionId, "This content comes from an older draft version. Reload the latest draft.");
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
    section.state = this.#blocked ? 'conflict' : 'dirty';
    section.message = this.#blocked
      ? "A version conflict was detected. Input on this page was kept. Saving is paused until you reload."
      : null;
    if (!this.#blocked) {
      section.code = null;
      section.failureId = null;
      section.operation = null;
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
      if (this.#blocked) throw new DraftRevisionConflictError();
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
      section.message = null;
      section.code = null;
      section.failureId = null;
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
    }).catch(() => undefined);
    return flushing;
  }

  async reconcile<Value>(sectionId: string): Promise<DraftSectionRead<Value>> {
    return this.#enqueue(async () => {
      const section = this.#requireSection(sectionId);
      if (this.#blocked) throw new DraftRevisionConflictError();
      section.state = 'reconciling';
      section.message = null;
      section.code = null;
      section.failureId = null;
      section.operation = null;
      this.#activeSection = sectionId;
      this.#publish();
      try {
        const loaded = await section.adapter.load();
        if (loaded.revision < this.#revision) {
          return this.#conflict(sectionId, "The server returned an older draft version");
        }
        this.#revision = loaded.revision;
        if (section.generation === section.savedGeneration) {
          section.value = loaded.value;
        }
        section.state = section.generation === section.savedGeneration ? 'clean' : 'dirty';
        this.#publish();
        return loaded as DraftSectionRead<Value>;
      } finally {
        this.#activeSection = null;
        this.#publish();
      }
    });
  }

  async structural(
    sectionId: string,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
    reloadSectionIds: readonly string[] = [sectionId],
    operation?: string,
  ): Promise<void> {
    await this.flush(sectionId);
    await this.#enqueue(() => this.#structuralNow(
      sectionId,
      mutate,
      reloadSectionIds,
      operation ?? null,
    ));
  }

  async agentStructural<Result extends DraftStructuralMutationResult>(
    input: DraftAgentStructuralInput<Result>,
  ): Promise<Result> {
    return this.#enqueue(async () => {
      if (this.#blocked) throw new DraftRevisionConflictError();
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
        null,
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
    if (this.#blocked) throw new DraftRevisionConflictError();

    while (section.savedGeneration < section.generation) {
      const sentGeneration = section.generation;
      const sentValue = section.value;
      section.state = 'saving';
      section.message = null;
      section.code = null;
      section.failureId = null;
      section.operation = null;
      this.#activeSection = sectionId;
      this.#publish();

      try {
        const result = await section.adapter.save(sentValue, this.#revision);
        this.#acceptRevision(result.revision, sectionId);
        section.savedGeneration = sentGeneration;
        if (section.generation === sentGeneration) delete section.dirtyOrigin;
      } catch (error) {
        Object.assign(section, getWorkshopAuthoringFailureDetails(error));
        if (error instanceof DraftRevisionConflictError) {
          return this.#conflict(sectionId, presentDraftMutationFailure(error));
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
        section.message = presentDraftMutationFailure(error);
        this.#publish();
        throw error;
      } finally {
        this.#activeSection = null;
      }
    }

    // With no pending changes, flush does not retry a failed operation; preserve its error state.
    // An ordinary save retry must not present an unresolved operation failure as saved.
    if (section.state !== 'error') {
      section.state = 'clean';
      section.message = null;
      section.code = null;
      section.failureId = null;
      section.operation = null;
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
    section.message = "Confirming whether the server saved the changes…";
    this.#publish();
    try {
      const loaded = await section.adapter.load();
      if (loaded.revision < this.#revision) {
        this.#conflict(sectionId, "The most recent save outcome could not be confirmed");
        return false;
      }
      const equal = section.adapter.equal ?? defaultEqual;
      if (!equal(loaded.value, sentValue)) {
        this.#conflict(sectionId, "Server content differs from the version just sent");
        return false;
      }
      this.#revision = loaded.revision;
      section.savedGeneration = sentGeneration;
      if (section.generation === sentGeneration) delete section.dirtyOrigin;
      section.state = section.generation === sentGeneration ? 'clean' : 'dirty';
      section.message = null;
      section.code = null;
      section.failureId = null;
      section.operation = null;
      this.#publish();
      return true;
    } catch (error) {
      this.#conflict(sectionId, `The most recent save outcome could not be confirmed: ${presentDraftMutationFailure(error)}`);
      return false;
    }
  }

  async #reconcileUncertainStructural(
    sectionId: string,
    revisionBeforeMutation: number,
    valueBeforeMutation: unknown,
  ): Promise<void> {
    const section = this.#requireSection(sectionId);
    section.state = 'reconciling';
    section.message = "Confirming whether the server performed this action…";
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
        return;
      }
      this.#conflict(sectionId, "The action outcome could not be confirmed. Reload the latest draft.");
    } catch (reconcileError) {
      if (reconcileError instanceof DraftRevisionConflictError) throw reconcileError;
      this.#conflict(
        sectionId,
        `The action outcome could not be confirmed: ${presentDraftMutationFailure(reconcileError)}`,
      );
    }
  }

  #acceptRevision(revision: number, sectionId: string): void {
    if (!Number.isSafeInteger(revision) || revision < this.#revision) {
      this.#conflict(sectionId, "The server returned an invalid draft revision");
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
    operation: string | null,
  ): Promise<DraftStructuralExecution<Result>> {
    if (this.#blocked) throw new DraftRevisionConflictError();
    const section = this.#requireSection(sectionId);
    section.state = 'saving';
    section.message = null;
    section.code = null;
    section.failureId = null;
    section.operation = operation;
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
          }
          reloadSection.state = reloadSection.generation === reloadSection.savedGeneration
            ? 'clean'
            : 'dirty';
        } catch (reloadError) {
          Object.assign(reloadSection, getWorkshopAuthoringFailureDetails(reloadError));
          // The mutation revision has already been accepted. Even an invalid
          // refresh revision cannot undo that acknowledgement.
          this.#block(
            reloadId,
            `The action completed, but local content could not be refreshed: ${presentDraftMutationFailure(
              reloadError,
              'The latest draft could not be loaded. Reload later. If it still fails, copy diagnostics when reporting the issue.',
            )}`,
          );
          return { result, reloadFailed: true };
        }
      }
      section.state = section.generation === section.savedGeneration ? 'clean' : 'dirty';
      if (section.state === 'clean') delete section.dirtyOrigin;
      section.message = null;
      section.code = null;
      section.failureId = null;
      section.operation = null;
      this.#publish();
      return { result, reloadFailed: false };
    } catch (error) {
      Object.assign(section, getWorkshopAuthoringFailureDetails(error));
      if (error instanceof DraftRevisionConflictError) {
        this.#conflict(sectionId, presentDraftMutationFailure(error));
      }
      if (error instanceof DraftMutationRequestError && error.uncertain) {
        await this.#reconcileUncertainStructural(
          sectionId,
          revisionBeforeMutation,
          valueBeforeMutation,
        );
      }
      section.state = section.generation === section.savedGeneration ? 'error' : 'dirty';
      if (section.state === 'error') delete section.dirtyOrigin;
      section.message = presentDraftMutationFailure(error);
      this.#publish();
      throw error;
    } finally {
      this.#activeSection = null;
      this.#publish();
    }
  }

  #conflict(sectionId: string, message: string): never {
    this.#block(sectionId, message);
    throw new DraftRevisionConflictError(message, this.#requireSection(sectionId).failureId);
  }

  #block(sectionId: string, message: string): void {
    this.#blocked = true;
    for (const [id, section] of this.#sections) {
      section.state = 'conflict';
      if (id !== sectionId) {
        section.code = null;
        section.failureId = null;
      }
      section.message = id === sectionId
        ? message
        : "Another action requires a reload. All autosaving has stopped.";
    }
    this.#publish();
  }

  #enqueue<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = this.#tail.then(operation, operation);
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
