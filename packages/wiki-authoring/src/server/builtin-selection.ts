import 'server-only';

import { and, asc, eq, sql } from 'drizzle-orm';

import { wikiResourceRevisionSchema } from '@daoyuan/content/wiki-dataset';
import { wikiDatasetIdSchema } from '@daoyuan/content/wiki-dataset/identity';
import { BUILTIN_WIKI_DATASET_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { wikiBuiltinDatasets } from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { inTransaction, portStep } from '@daoyuan/effect-kit/ports';

/** The manifest a builtin Dataset currently has selected. */
export type WikiBuiltinSelection = Readonly<{ datasetId: string; manifestRevision: string }>;

export type WikiBuiltinSelectionRequest = Readonly<{
  datasetId: string;
  /** The revision the caller read, or null when it read no selection. */
  expected: string | null;
  manifestRevision: string;
}>;

/**
 * `selected` committed the new reference; `unchanged` found it already
 * selected (an identical or retried selection); `conflict` found another
 * reference than the caller expected and changed nothing.
 */
export type WikiBuiltinSelectionOutcome = 'selected' | 'unchanged' | 'conflict';

export function readWikiBuiltinSelections(database: WorkshopDatabase): Promise<WikiBuiltinSelection[]> {
  return database
    .select({
      datasetId: wikiBuiltinDatasets.datasetId,
      manifestRevision: wikiBuiltinDatasets.manifestRevision,
    })
    .from(wikiBuiltinDatasets)
    .orderBy(asc(wikiBuiltinDatasets.datasetId));
}

function parseRequest(request: WikiBuiltinSelectionRequest): WikiBuiltinSelectionRequest {
  const datasetId = wikiDatasetIdSchema.parse(request.datasetId);
  if (!datasetId.startsWith(BUILTIN_WIKI_DATASET_ID_PREFIX)) throw new TypeError(`${datasetId} is not a builtin Dataset`);
  return {
    datasetId,
    expected: request.expected === null ? null : wikiResourceRevisionSchema.parse(request.expected),
    manifestRevision: wikiResourceRevisionSchema.parse(request.manifestRevision),
  };
}

/**
 * Selects one builtin Dataset's manifest in its own transaction, only while
 * the stored reference is still the one the caller expected. The manifest and
 * everything it reaches must already be uploaded: the publication that
 * follows only references them.
 */
export function selectWikiBuiltinDataset(
  database: WorkshopDatabase,
  input: WikiBuiltinSelectionRequest,
): Promise<WikiBuiltinSelectionOutcome> {
  const request = parseRequest(input);
  return runPromise(inTransaction(database, (transaction) => Effect.gen(function* () {
    const { expected } = request;
    if (expected !== request.manifestRevision) {
      const written = expected === null
        ? (yield* portStep(() => transaction
          .insert(wikiBuiltinDatasets)
          .values({ datasetId: request.datasetId, manifestRevision: request.manifestRevision })
          .onConflictDoNothing()
          .returning({ datasetId: wikiBuiltinDatasets.datasetId })))
        : (yield* portStep(() => transaction
          .update(wikiBuiltinDatasets)
          .set({ manifestRevision: request.manifestRevision, selectedAt: sql`now()` })
          .where(and(
            eq(wikiBuiltinDatasets.datasetId, request.datasetId),
            eq(wikiBuiltinDatasets.manifestRevision, expected),
          ))
          .returning({ datasetId: wikiBuiltinDatasets.datasetId })));
      if (written.length > 0) return 'selected';
    }
    const [current] = yield* portStep(() => transaction
      .select({ manifestRevision: wikiBuiltinDatasets.manifestRevision })
      .from(wikiBuiltinDatasets)
      .where(eq(wikiBuiltinDatasets.datasetId, request.datasetId)));
    return current?.manifestRevision === request.manifestRevision ? 'unchanged' : 'conflict';
  })));
}
