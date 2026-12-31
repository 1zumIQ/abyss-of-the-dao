import 'server-only';

import { DurableObject } from 'cloudflare:workers';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  wikiCatalogPointerAdvanceCodec,
  wikiCatalogPointerAdvanceResultCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiResourceRevisionSchema,
  type WikiCatalogPointerAdvanceResult,
} from '@daoyuan/content/wiki-dataset';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

import { WIKI_CATALOG_POINTER_NAME } from '../wiki-datasets';
import {
  WIKI_PAGE_REFRESH_MAX_TRANSITIONS,
  wikiPageRefreshTargetSchema,
  type WikiPageRefreshTarget,
} from '@/platform/catalog/page-refresh-target';

/**
 * The catalog pointer: the one mutable value of the Wiki Datasets, kept in a
 * single Durable Object so every reader and the sole writer see it strongly
 * consistently. The publication Workflow advances it by compare-and-set over
 * the `WikiCatalogPointerBinding` entrypoint; every request of the Wiki that
 * renders the catalog reads it. Immutable values stay in Workers KV: they are
 * written before the pointer names them and no reader asks for them earlier,
 * so no location has cached them as missing when it first reads them.
 *
 * The object also owns page freshness: each advance records its transition
 * and sets the alarm, which purges the pages the transitions change, repeats
 * the purge `SETTLE_DELAY_MS` later and retries a failed purge with backoff.
 * An alarm that a failed write lost is restored when the object starts and on
 * each advance that does not move the pointer; an alarm that is set keeps its
 * time.
 * See "Page refresh" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

const STATE_KEY = 'state';
/** Longer than any render, so a render that read the old pointer has stored its page by then. */
const SETTLE_DELAY_MS = 30_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 10 * 60_000;

/**
 * The object's stored state, a persisted lineage: it outlives deployments of
 * the Worker that reads it.
 */
const pointerStateCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    catalog: wikiResourceRevisionSchema.nullable(),
    /** What has not been purged since the last advances. */
    pending: wikiPageRefreshTargetSchema.nullable(),
    /** Counts advances, so a purge that finishes after another advance keeps the newer pending work. */
    generation: z.number().int().nonnegative(),
    /** A completed purge, repeated once renders that read the old pointer have stored. */
    settling: z.object({ target: wikiPageRefreshTargetSchema, at: z.number() }).nullable(),
    /** Consecutive failed purges, for the retry backoff. */
    failures: z.number().int().nonnegative(),
  }),
});
type PointerState = Readonly<ReturnType<typeof pointerStateCodec.encode>['data']>;

type PageRefreshExports = Readonly<{
  WikiPageRefresh: Readonly<{ refresh(target: string): Promise<void> }>;
}>;

type CatalogPointerEnvironment = Readonly<{ WIKI_DATASETS?: KVNamespace }>;

const ALL: WikiPageRefreshTarget = { kind: 'all' };

/**
 * The object cannot tell which catalog is published: its own state or the
 * `wiki:current` copy holds bytes it cannot decode, and nothing else names the
 * pointer. It then serves nothing and stores nothing, so the bytes stay for a
 * Worker version, or an operator, that can read them.
 */
class WikiCatalogPointerUnknownError extends Data.TaggedError('WikiCatalogPointerUnknownError')<{
  readonly reason: 'copy-missing' | 'copy-unreadable';
  readonly state: 'absent' | 'unreadable';
  readonly cause: unknown;
}> {
  override readonly message = 'The published catalog is unknown';
}

/** An object that cannot load starts again for every request, so an isolate records each cause once per window. */
const recordLoadFailure = createRepeatedFailures<string>();

/** The union of two targets, in transition order; a full refresh past the transition bound. */
function mergeTargets(left: WikiPageRefreshTarget | null, right: WikiPageRefreshTarget): WikiPageRefreshTarget {
  if (left === null) return right;
  if (left.kind === 'all' || right.kind === 'all') return ALL;
  const transitions = [...left.transitions, ...right.transitions];
  return transitions.length > WIKI_PAGE_REFRESH_MAX_TRANSITIONS ? ALL : { kind: 'transitions', transitions };
}

function retryDelay(failures: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS);
}

export class WikiCatalogPointer extends DurableObject<CatalogPointerEnvironment> {
  #state!: PointerState;
  /** Whether this instance runs its alarm, which sets the next alarm itself when it ends. */
  #alarmRunning = false;

  /** The wall clock alarms are set by; tests pass their own. */
  readonly #now: () => number;

  constructor(
    ctx: DurableObjectState,
    env: CatalogPointerEnvironment,
    { now = Date.now }: Readonly<{ now?: () => number }> = {},
  ) {
    super(ctx, env);
    this.#now = now;
    void ctx.blockConcurrencyWhile(() => runPromise(Effect.gen({ self: this }, function* () {
      this.#state = yield* failWithRecordedDefects(this.#load()).pipe(Effect.tapError((error) => Effect.sync(() => {
        const reason = error instanceof WikiCatalogPointerUnknownError ? error.reason : 'storage-failed';
        recordLoadFailure(reason, (suppressedRecords) => logWikiServerFailure({
          event: 'wiki_catalog_pointer_load_failure',
          operation: 'load_wiki_catalog_pointer',
          reason,
          suppressedRecords,
          ...(error instanceof WikiCatalogPointerUnknownError ? { state: error.state } : {}),
        }, error));
      })));
      // Reads do not need the alarm, so a failed restore must not reset the
      // object: the next advance that moves nothing tries again. A restore here
      // is not reported. An object started to deliver its alarm may find none
      // set, and that alarm replaces the restored one when it ends.
      yield* failWithRecordedDefects(this.#restoreAlarm()).pipe(
        Effect.catch((error) => Effect.sync(() => logWikiServerFailure({
          event: 'wiki_catalog_pointer_alarm_restore_failure',
          operation: 'restore_wiki_catalog_pointer_alarm',
        }, error))),
      );
    })));
  }

  #load(): Effect.Effect<PointerState, unknown> {
    return Effect.gen({ self: this }, function* () {
      const stored: unknown = yield* portStep(() => this.ctx.storage.get(STATE_KEY));
      if (stored === undefined) return yield* this.#adopt();
      const decoded = pointerStateCodec.safeDecode(stored);
      if (decoded.success) return decoded.data.data;
      const adopted = yield* this.#adopt({ unreadable: decoded.error });
      logWikiServerFailure({
        event: 'wiki_catalog_pointer_state_unreadable',
        operation: 'load_wiki_catalog_pointer',
      }, decoded.error);
      return adopted;
    });
  }

  /**
   * A pointer from the `wiki:current` copy the publication Workflow writes.
   * On first creation nothing is pending: the object serves a new Worker
   * version, whose Response Store starts empty, and a missing copy means
   * nothing is published yet. Deployed pointers already live here; first
   * creation still seeds a local namespace's object, and a rebuilt one, from
   * the copy.
   *
   * The copy also replaces a state this version cannot decode: it trails the
   * pointer by at most a failed write, and a full refresh covers whatever the
   * state had pending. Only a copy that names a catalog does.
   */
  #adopt(state?: Readonly<{ unreadable: Error }>): Effect.Effect<PointerState, unknown> {
    return Effect.gen({ self: this }, function* () {
      const json = (yield* portStep(() => this.env.WIKI_DATASETS?.get(wikiDatasetKeys.current, 'text'))) ?? null;
      if (json === null && state !== undefined) {
        return yield* new WikiCatalogPointerUnknownError({
          reason: 'copy-missing', state: 'unreadable', cause: state.unreadable,
        });
      }
      const copy = json === null ? null : wikiCurrentPointerCodec.safeDecodeJson(json);
      if (copy?.success === false) {
        return yield* new WikiCatalogPointerUnknownError({
          reason: 'copy-unreadable', state: state === undefined ? 'absent' : 'unreadable', cause: copy.error,
        });
      }
      const adopted: PointerState = {
        catalog: copy?.data.data.catalog ?? null,
        pending: state === undefined ? null : ALL,
        generation: 0,
        settling: null,
        failures: 0,
      };
      yield* this.#save(adopted);
      if (adopted.pending !== null) yield* this.#schedule();
      return adopted;
    });
  }

  #save(state: PointerState): Effect.Effect<void, unknown> {
    return portStep(() => {
      this.#state = state;
      return this.ctx.storage.put(STATE_KEY, pointerStateCodec.encode(state));
    });
  }

  /** `wikiCurrentPointerCodec` JSON, or null while nothing is published. */
  read(): string | null {
    const { catalog } = this.#state;
    return catalog === null ? null : wikiCurrentPointerCodec.encodeJson({ catalog });
  }

  /** Takes `wikiCatalogPointerAdvanceCodec` JSON; answers `wikiCatalogPointerAdvanceResultCodec` JSON. */
  advance(request: string): Promise<string> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const decoded = wikiCatalogPointerAdvanceCodec.safeDecodeJson(request);
      if (!decoded.success) return yield* Effect.fail(new TypeError('The catalog pointer advance is invalid', { cause: decoded.error }));
      const { from, to } = decoded.data.data;
      const state = this.#state;
      const answer = (outcome: WikiCatalogPointerAdvanceResult['outcome']) => (
        wikiCatalogPointerAdvanceResultCodec.encodeJson({ outcome, catalog: this.#state.catalog })
      );
      // A retried advance whose answer was lost finds its own target, and a run
      // with nothing new to publish advances to the catalog it read. Neither moves
      // the pointer, nor does a stale advance, but each restores an alarm an
      // earlier write lost. A failed restore rejects, so the run retries.
      if (state.catalog === to || state.catalog !== from) {
        const outcome = state.catalog === to ? 'current' : 'conflict';
        if (yield* this.#restoreAlarm()) {
          const { pending, settling } = this.#state;
          logWikiServerFailure({
            event: 'wiki_catalog_pointer_alarm_restored',
            operation: 'restore_wiki_catalog_pointer_alarm',
            stage: pending === null ? 'settle' : 'refresh',
            scope: (pending ?? settling?.target ?? ALL).kind,
          }, undefined, 'warning');
        }
        return answer(outcome);
      }
      yield* this.#save({
        ...state,
        catalog: to,
        // The first publication has no earlier catalog to compare with.
        pending: mergeTargets(
          state.pending,
          from === null ? ALL : { kind: 'transitions', transitions: [{ previous: from, current: to }] },
        ),
        generation: state.generation + 1,
      });
      yield* this.#schedule();
      return answer('advanced');
    }));
  }

  alarm(): Promise<void> {
    // The alarm purges published pages, the pointer's longest-running work.
    // The Worker exports this object observed: the alarm is an announced invocation.
    return runPromise(Effect.suspend(() => {
      this.#alarmRunning = true;
      return this.#runAlarm();
    }).pipe(Effect.ensuring(Effect.sync(() => {
      this.#alarmRunning = false;
    }))));
  }

  /** Purges pending work, or repeats a settled purge once due, then sets the next alarm. */
  #runAlarm(): Effect.Effect<void, unknown> {
    const { pending, settling, generation } = this.#state;
    const purge = Effect.gen({ self: this }, function* () {
      if (pending !== null) {
        yield* this.#purge(pending);
        const state = this.#state;
        // Advances append to the pending list. Keep only that suffix, unless the
        // list collapsed to a full refresh and the new transitions are unknown.
        let remaining = state.generation === generation ? null : state.pending;
        if (remaining?.kind === 'transitions' && pending.kind === 'transitions') {
          remaining = { kind: 'transitions', transitions: remaining.transitions.slice(pending.transitions.length) };
        }
        yield* this.#save({
          ...state,
          pending: remaining,
          settling: { target: mergeTargets(state.settling?.target ?? null, pending), at: this.#now() + SETTLE_DELAY_MS },
          failures: 0,
        });
      } else if (settling !== null && this.#now() >= settling.at) {
        yield* this.#purge(settling.target);
        yield* this.#save({ ...this.#state, settling: null, failures: 0 });
      }
      return true;
    });
    const retry = (error: unknown) => Effect.gen({ self: this }, function* () {
      const failures = this.#state.failures + 1;
      logWikiServerFailure({
        event: 'wiki_page_refresh_failure',
        operation: 'refresh_wiki_pages',
        stage: pending === null ? 'settle' : 'refresh',
        scope: (pending ?? settling?.target ?? ALL).kind,
        attempt: failures,
      }, error);
      yield* this.#save({ ...this.#state, failures });
      yield* portStep(() => this.ctx.storage.setAlarm(this.#now() + retryDelay(failures)));
      return false;
    });
    return Effect.gen({ self: this }, function* () {
      const purged = yield* failWithRecordedDefects(purge).pipe(Effect.catch(retry));
      if (purged) yield* this.#schedule();
    });
  }

  #purge(target: WikiPageRefreshTarget): Effect.Effect<void, unknown> {
    const { WikiPageRefresh } = this.ctx.exports as unknown as PageRefreshExports;
    return portStep(() => WikiPageRefresh.refresh(JSON.stringify(target)));
  }

  #schedule(): Effect.Effect<void, unknown> {
    return portStep(() => {
      const { pending, settling } = this.#state;
      if (pending !== null) return this.ctx.storage.setAlarm(this.#now());
      if (settling !== null) return this.ctx.storage.setAlarm(settling.at);
      return this.ctx.storage.deleteAlarm();
    });
  }

  /**
   * Sets the alarm that stored work needs when none is set. The state is
   * written before its alarm, so a failed alarm write can leave pending or
   * settling work without one. An alarm that is set keeps its time, so a retry
   * waiting out its backoff is not brought forward, and a running alarm sets
   * the next one itself when it ends. Answers whether it set one.
   */
  #restoreAlarm(): Effect.Effect<boolean, unknown> {
    return Effect.gen({ self: this }, function* () {
      const { pending, settling } = this.#state;
      if ((pending === null && settling === null) || this.#alarmRunning) return false;
      if ((yield* portStep(() => this.ctx.storage.getAlarm())) !== null) return false;
      yield* this.#schedule();
      return true;
    });
  }
}

/** The singleton stub. */
export function wikiCatalogPointer(
  namespace: DurableObjectNamespace<WikiCatalogPointer>,
): DurableObjectStub<WikiCatalogPointer> {
  return namespace.getByName(WIKI_CATALOG_POINTER_NAME);
}
