import 'server-only';

import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';

import {
  wikiCatalogPointerAdvanceCodec,
  wikiCatalogPointerAdvanceResultCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiResourceRevisionSchema,
  type WikiCatalogPointerAdvanceResult,
} from '@daoyuan/content/wiki-dataset';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { logWikiServerFailure, logWikiServerWarning } from '@daoyuan/wiki-observability/server';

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
    void ctx.blockConcurrencyWhile(async () => {
      this.#state = await this.#load();
      // Reads do not need the alarm, so a failed restore must not reset the
      // object: the next advance that moves nothing tries again. A restore here
      // is not reported. An object started to deliver its alarm may find none
      // set, and that alarm replaces the restored one when it ends.
      try {
        await this.#restoreAlarm();
      } catch (error) {
        logWikiServerFailure({
          event: 'wiki_catalog_pointer_alarm_restore_failure',
          operation: 'restore_wiki_catalog_pointer_alarm',
        }, error);
      }
    });
  }

  async #load(): Promise<PointerState> {
    const stored: unknown = await this.ctx.storage.get(STATE_KEY);
    if (stored === undefined) return this.#adopt(null);
    const decoded = pointerStateCodec.safeDecode(stored);
    if (decoded.success) return decoded.data.data;
    // The copy trails the pointer by at most a failed write, and a full
    // refresh covers whatever the lost state had pending.
    logWikiServerFailure({ event: 'wiki_catalog_pointer_state_unreadable', operation: 'load_wiki_catalog_pointer' });
    return this.#adopt(ALL);
  }

  /**
   * A pointer from the `wiki:current` copy the publication Workflow writes.
   * On first creation nothing is pending: the object serves a new Worker
   * version, whose Response Store starts empty. Deployed pointers already live
   * here; first creation still seeds a local namespace's object, and a
   * rebuilt one, from the copy.
   */
  async #adopt(pending: WikiPageRefreshTarget | null): Promise<PointerState> {
    const json = await this.env.WIKI_DATASETS?.get(wikiDatasetKeys.current, 'text') ?? null;
    const pointer = json === null ? null : wikiCurrentPointerCodec.safeDecodeJson(json);
    const state: PointerState = {
      catalog: pointer?.success ? pointer.data.data.catalog : null,
      pending,
      generation: 0,
      settling: null,
      failures: 0,
    };
    await this.#save(state);
    if (pending !== null) await this.#schedule();
    return state;
  }

  async #save(state: PointerState): Promise<void> {
    this.#state = state;
    await this.ctx.storage.put(STATE_KEY, pointerStateCodec.encode(state));
  }

  /** `wikiCurrentPointerCodec` JSON, or null while nothing is published. */
  read(): string | null {
    const { catalog } = this.#state;
    return catalog === null ? null : wikiCurrentPointerCodec.encodeJson({ catalog });
  }

  /** Takes `wikiCatalogPointerAdvanceCodec` JSON; answers `wikiCatalogPointerAdvanceResultCodec` JSON. */
  async advance(request: string): Promise<string> {
    const decoded = wikiCatalogPointerAdvanceCodec.safeDecodeJson(request);
    if (!decoded.success) throw new TypeError('The catalog pointer advance is invalid');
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
      if (await this.#restoreAlarm()) {
        const { pending, settling } = this.#state;
        logWikiServerWarning({
          event: 'wiki_catalog_pointer_alarm_restored',
          operation: 'restore_wiki_catalog_pointer_alarm',
          stage: pending === null ? 'settle' : 'refresh',
          scope: (pending ?? settling?.target ?? ALL).kind,
        });
      }
      return answer(outcome);
    }
    await this.#save({
      ...state,
      catalog: to,
      // The first publication has no earlier catalog to compare with.
      pending: mergeTargets(
        state.pending,
        from === null ? ALL : { kind: 'transitions', transitions: [{ previous: from, current: to }] },
      ),
      generation: state.generation + 1,
    });
    await this.#schedule();
    return answer('advanced');
  }

  async alarm(): Promise<void> {
    this.#alarmRunning = true;
    try {
      // The alarm purges published pages, the pointer's longest-running work.
      // The Worker exports this object observed: the alarm is an announced invocation.
      await this.#runAlarm();
    } finally {
      this.#alarmRunning = false;
    }
  }

  /** Purges pending work, or repeats a settled purge once due, then sets the next alarm. */
  async #runAlarm(): Promise<void> {
    const { pending, settling, generation } = this.#state;
    try {
      if (pending !== null) {
        await this.#purge(pending);
        const state = this.#state;
        await this.#save({
          ...state,
          // An advance during the purge left newer transitions, which the next alarm purges.
          pending: state.generation === generation ? null : state.pending,
          settling: { target: mergeTargets(state.settling?.target ?? null, pending), at: this.#now() + SETTLE_DELAY_MS },
          failures: 0,
        });
      } else if (settling !== null && this.#now() >= settling.at) {
        await this.#purge(settling.target);
        await this.#save({ ...this.#state, settling: null, failures: 0 });
      }
    } catch (error) {
      const failures = this.#state.failures + 1;
      logWikiServerFailure({
        event: 'wiki_page_refresh_failure',
        operation: 'refresh_wiki_pages',
        stage: pending === null ? 'settle' : 'refresh',
        scope: (pending ?? settling?.target ?? ALL).kind,
        attempt: failures,
      }, error);
      await this.#save({ ...this.#state, failures });
      await this.ctx.storage.setAlarm(this.#now() + retryDelay(failures));
      return;
    }
    await this.#schedule();
  }

  async #purge(target: WikiPageRefreshTarget): Promise<void> {
    const { WikiPageRefresh } = this.ctx.exports as unknown as PageRefreshExports;
    await WikiPageRefresh.refresh(JSON.stringify(target));
  }

  async #schedule(): Promise<void> {
    const { pending, settling } = this.#state;
    if (pending !== null) await this.ctx.storage.setAlarm(this.#now());
    else if (settling !== null) await this.ctx.storage.setAlarm(settling.at);
    else await this.ctx.storage.deleteAlarm();
  }

  /**
   * Sets the alarm that stored work needs when none is set. The state is
   * written before its alarm, so a failed alarm write can leave pending or
   * settling work without one. An alarm that is set keeps its time, so a retry
   * waiting out its backoff is not brought forward, and a running alarm sets
   * the next one itself when it ends. Answers whether it set one.
   */
  async #restoreAlarm(): Promise<boolean> {
    const { pending, settling } = this.#state;
    if ((pending === null && settling === null) || this.#alarmRunning) return false;
    if (await this.ctx.storage.getAlarm() !== null) return false;
    await this.#schedule();
    return true;
  }
}

/** The singleton stub. */
export function wikiCatalogPointer(
  namespace: DurableObjectNamespace<WikiCatalogPointer>,
): DurableObjectStub<WikiCatalogPointer> {
  return namespace.getByName(WIKI_CATALOG_POINTER_NAME);
}
