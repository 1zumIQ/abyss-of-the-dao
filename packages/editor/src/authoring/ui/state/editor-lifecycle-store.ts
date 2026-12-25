'use client';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';
import { isRetryableWorkshopDataError, workshopDataMismatch } from '@daoyuan/workshop-client/data';

import { getEditorShell } from '../api/editor-shell';
import { authoring } from '../api/request';
import { VALIDATION_POLL_MAX_ERRORS } from '../editor/data/validation-polling';

/**
 * Refreshes the editor in the background. A failed read keeps the read model
 * the author already sees, and focus, reconnecting and the next publication
 * poll each read again. The lifecycle store counts it for the publication card.
 */
export function refreshInBackground(refreshEditor: () => Promise<unknown>): Effect.Effect<void> {
  // The author keeps the read model on screen, and the next trigger reads again.
  return Effect.tryPromise(() => refreshEditor()).pipe(Effect.catch(() => Effect.void));
}

/** Reads of the editor that failed since the last one that succeeded. */
type EditorReadFailure = Readonly<{ error: unknown; consecutive: number }>;

type CommittedValidationRun = Readonly<{ run: WorkshopAuthorValidationRunTransportV1 }>;

export function isPublicationPending(editor: WorkshopAuthoringEditorReadModelV1 | null): boolean {
  return editor?.stage === 'approved' || editor?.stage === 'publishing';
}

/**
 * The Draft's editor read model, how its reads went and the validation run the
 * latest release command returned. Consumers subscribe to it, so a read that
 * answers renders only what shows its result.
 */
export class DraftEditorLifecycleStore {
  readonly #draftId: string;
  #editor: WorkshopAuthoringEditorReadModelV1 | null;
  #readFailure: EditorReadFailure | null = null;
  #committedValidationRun: CommittedValidationRun | null = null;
  #refreshGeneration = 0;
  readonly #runner: EffectRunner;
  #refresh: Readonly<{
    generation: number;
    request: Fiber.Fiber<WorkshopAuthoringEditorReadModelV1, unknown>;
  }> | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(
    draftId: string,
    editor: WorkshopAuthoringEditorReadModelV1 | null,
    runner: EffectRunner,
  ) {
    this.#draftId = draftId;
    this.#editor = editor;
    this.#runner = runner;
  }

  readonly getSnapshot = () => this.#editor;

  /**
   * Set while a publication runs and its status cannot be read. One lost read
   * is made up by the next poll; a failure that repeats, or that reading again
   * cannot fix, leaves the author with an outdated status.
   */
  readonly getPublicationReadFailure = (): EditorReadFailure | null => {
    const failure = this.#readFailure;
    return isPublicationPending(this.#editor) && failure !== null
      && (failure.consecutive >= VALIDATION_POLL_MAX_ERRORS || !isRetryableWorkshopDataError(failure.error))
      ? failure
      : null;
  };

  readonly getCommittedValidationRun = () => this.#committedValidationRun;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  refresh(expectedRevision: () => number, fresh = false): Promise<WorkshopAuthoringEditorReadModelV1> {
    let refresh = this.#refresh;
    if (fresh || !refresh || refresh.generation !== this.#refreshGeneration) {
      const generation = ++this.#refreshGeneration;
      const request = fork(portStep(() => getEditorShell(this.#draftId)).pipe(
        Effect.filterOrFail(
          (next) => next.draft.draftId === this.#draftId,
          () => workshopDataMismatch(
            'The editor read answered with another Draft',
            authoring('get_editor_shell'),
            { code: 'DRAFT_IDENTITY_MISMATCH' },
          ),
        ),
        Effect.tap(() => Effect.sync(() => { this.#settleRead(generation, null); })),
      ), {
        runner: this.#runner,
        // Every caller of this read joins it and receives its failure too.
        onFailure: ({ primary }) => {
          this.#settleRead(generation, {
            error: primary?.error,
            consecutive: (this.#readFailure?.consecutive ?? 0) + 1,
          });
        },
      });
      request.addObserver(() => {
        if (this.#refresh?.generation === generation) this.#refresh = null;
      });
      refresh = { generation, request };
      this.#refresh = refresh;
    }
    const { generation, request } = refresh;
    return runPromise(Fiber.join(request).pipe(Effect.tap((next) => Effect.sync(() => {
      if (generation === this.#refreshGeneration) {
        this.#replaceCurrent(next, expectedRevision());
      }
    }))), { runner: this.#runner });
  }

  /** Records how a read ended, unless a newer read or edit superseded it. */
  #settleRead(generation: number, failure: EditorReadFailure | null): void {
    if (generation !== this.#refreshGeneration || failure === this.#readFailure) return;
    this.#readFailure = failure;
    this.#emit();
  }

  replace(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    if (next.draft.draftId !== this.#draftId) {
      throw new Error('The editor page passed another Draft to this provider');
    }
    this.#refreshGeneration += 1;
    return this.#replaceCurrent(next, expectedRevision);
  }

  #replaceCurrent(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    if (next.draft.revision !== expectedRevision) return false;
    this.#editor = next;
    this.#emit();
    return true;
  }

  update(
    transform: (
      current: WorkshopAuthoringEditorReadModelV1,
    ) => WorkshopAuthoringEditorReadModelV1,
  ): void {
    if (!this.#editor) return;
    this.#refreshGeneration += 1;
    this.#editor = transform(this.#editor);
    this.#emit();
  }

  commitValidationRun(run: WorkshopAuthorValidationRunTransportV1): void {
    // A fresh wrapper lets the validation view adopt even an identical run.
    this.#committedValidationRun = { run };
    this.#emit();
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}
