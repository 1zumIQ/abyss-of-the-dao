import 'server-only';

import { WIKI_CURRENT_POINTER_CACHE_TTL_SECONDS } from '@daoyuan/content/wiki-dataset';

import { WikiPublicationSourceError, type WikiPublicationSelections } from './projection';
import { publishWikiCatalog, type WikiPublicationResult } from './publish';
import { retainWikiDatasets, type WikiRetentionResult } from './retention';
import type { WikiDatasetStore } from './store';
import { takeDownWikiEntry, WikiTakedownRefusedError, type WikiTakedownResult } from './takedown';
import type { WikiPublicationWorkflowInput } from './workflow-input';

/** What one run of the publication Workflow did, by its task. */
export type WikiPublicationRun =
  | (WikiPublicationResult & Readonly<{ task: 'publish' }>)
  | (WikiRetentionResult & Readonly<{ task: 'retain' }>)
  | (WikiTakedownResult & Readonly<{ task: 'takedown' }>);

/**
 * Runs one task of the publication Workflow against the store. It is the
 * whole body of the Workflow's single `step.do()` callback: every task reads
 * and writes inside that one step, so a retry starts from current state and
 * the sole-writer limit covers all of it.
 *
 * A takedown projects current selections first, so the removal that precedes
 * it (an unpublish, a withdrawal, a yank) is in the catalog before it checks
 * that the catalog no longer lists the entry.
 */
export async function runWikiPublicationTask(
  input: WikiPublicationWorkflowInput,
  dependencies: Readonly<{
    store: WikiDatasetStore;
    /** Reads one consistent snapshot; its transaction ends before any store I/O. */
    readSelections: () => Promise<WikiPublicationSelections>;
  }>,
): Promise<WikiPublicationRun> {
  const { store, readSelections } = dependencies;
  switch (input.task) {
    case 'publish':
      return { task: 'publish', ...await publishWikiCatalog({ store, readSelections }) };
    case 'retain':
      return { task: 'retain', ...await retainWikiDatasets({ store }) };
    case 'takedown':
      await publishWikiCatalog({ store, readSelections });
      return { task: 'takedown', ...await takeDownWikiEntry({ store, entry: input.entry }) };
  }
}

/**
 * Whether running the task again can end differently. A selected document
 * that cannot be projected stays unprojectable, and an entry that is still
 * published stays published until someone removes it.
 */
export function isRetryableWikiPublicationFailure(error: unknown): boolean {
  return !(error instanceof WikiPublicationSourceError || error instanceof WikiTakedownRefusedError);
}

/**
 * A publish run that takes longer than this from its request to its pointer
 * write is reported: by then a page has waited more than its own freshness
 * bound (the pointer cache plus the 300-second revalidation) on publication
 * alone.
 */
export const WIKI_PUBLICATION_LAG_WARNING_MS = (WIKI_CURRENT_POINTER_CACHE_TTL_SECONDS + 300) * 1_000;

/** One line per finished run, for Workers Logs. */
export type WikiPublicationRunRecord = Readonly<{
  event: 'wiki.publication_run';
  executionId: string;
  /** From the run's request (the instance's creation) to its end: queueing, retries and the work. */
  lagMs: number;
}> & WikiPublicationRun & Readonly<{ origin?: string }>;

/** A finished run that an operator should look at, reported as a warning. */
export type WikiPublicationRunWarning = Readonly<{
  operation: 'observe_wiki_publication_lag' | 'observe_wiki_publication_without_search';
  message: string;
  kind: 'WikiPublicationReconciled' | 'WikiPublicationLagged' | 'WikiPublicationWithoutSearch';
  durationMs?: number;
}>;

/**
 * The record of a finished run and the warnings it raises:
 *
 * - a scheduled run that had to publish. Every selection and source event
 *   requests its own run, so the reconciliation finds work only when a
 *   request was lost, a run finished early on a stale pointer, or a
 *   deployment changed the projection format;
 * - a requested run that published later than the lag bound;
 * - a catalog published without Workshop search, because the entries exceed
 *   what one index admits.
 */
export function observeWikiPublicationRun(
  input: WikiPublicationWorkflowInput,
  run: WikiPublicationRun,
  execution: Readonly<{ executionId: string; requestedAt: number; finishedAt: number }>,
): Readonly<{ record: WikiPublicationRunRecord; warnings: readonly WikiPublicationRunWarning[] }> {
  const lagMs = Math.max(0, execution.finishedAt - execution.requestedAt);
  const record: WikiPublicationRunRecord = {
    event: 'wiki.publication_run',
    executionId: execution.executionId,
    ...(input.task === 'publish' ? { origin: input.origin } : {}),
    lagMs,
    ...run,
  };
  const warnings: WikiPublicationRunWarning[] = [];
  if (input.task === 'publish' && run.task === 'publish' && run.status === 'published') {
    if (input.origin === 'scheduled') {
      warnings.push({
        operation: 'observe_wiki_publication_lag',
        message: 'The scheduled Wiki publication published selections no requested run had published',
        kind: 'WikiPublicationReconciled',
      });
    } else if (lagMs > WIKI_PUBLICATION_LAG_WARNING_MS) {
      warnings.push({
        operation: 'observe_wiki_publication_lag',
        message: 'A Wiki publication took longer than its lag bound',
        kind: 'WikiPublicationLagged',
        durationMs: lagMs,
      });
    }
    if (run.withoutSearch) {
      warnings.push({
        operation: 'observe_wiki_publication_without_search',
        message: 'The Wiki catalog was published without Workshop search',
        kind: 'WikiPublicationWithoutSearch',
      });
    }
  }
  return { record, warnings };
}
