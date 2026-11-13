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

  constructor(ctx: DurableObjectState, env: CatalogPointerEnvironment) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.#state = await this.#load();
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
   * version, whose Response Store starts empty. Remove the first-creation path
   * once Preview's pointer lives here; Production has no namespace to adopt.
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
    // A retried advance whose answer was lost finds its own target.
    if (state.catalog === to) return answer('current');
    if (state.catalog !== from) return answer('conflict');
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
    const { pending, settling, generation } = this.#state;
    try {
      if (pending !== null) {
        await this.#purge(pending);
        const state = this.#state;
        await this.#save({
          ...state,
          // An advance during the purge left newer transitions, which the next alarm purges.
          pending: state.generation === generation ? null : state.pending,
          settling: { target: mergeTargets(state.settling?.target ?? null, pending), at: Date.now() + SETTLE_DELAY_MS },
          failures: 0,
        });
      } else if (settling !== null && Date.now() >= settling.at) {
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
      await this.ctx.storage.setAlarm(Date.now() + retryDelay(failures));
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
    if (pending !== null) await this.ctx.storage.setAlarm(Date.now());
    else if (settling !== null) await this.ctx.storage.setAlarm(settling.at);
    else await this.ctx.storage.deleteAlarm();
  }
}

/** The singleton stub. */
export function wikiCatalogPointer(
  namespace: DurableObjectNamespace<WikiCatalogPointer>,
): DurableObjectStub<WikiCatalogPointer> {
  return namespace.getByName(WIKI_CATALOG_POINTER_NAME);
}
