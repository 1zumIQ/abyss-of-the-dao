import 'server-only';

import type {
  WikiGenerationEntryOutcome,
  WikiGenerationLaneInterruption,
  WikiGenerationLaneResult,
  WikiGenerationUsage,
} from '@daoyuan/wiki-authoring/agent/generation';

/**
 * The `wiki.generation_lane` records an operator reads lane outcomes and
 * spend from. The lane's Workflow writes one when the lane completes or stops
 * on an error, and reconciliation one for a lane it settled after its Workflow
 * ended without reporting; the lane Agent answers its usage to one of them.
 */

/** A lane's entries by outcome, and its failed entries by reason. */
function countWikiGenerationEntries(entries: readonly WikiGenerationEntryOutcome[]) {
  const counts: Record<string, number> = {};
  const failedByReason: Record<string, number> = {};
  for (const entry of entries) {
    counts[entry.status] = (counts[entry.status] ?? 0) + 1;
    if (entry.status === 'failed') failedByReason[entry.reason] = (failedByReason[entry.reason] ?? 0) + 1;
  }
  return { counts, failedByReason };
}

function laneIdentity({ runId, lane, packageId, version }: WikiGenerationLaneResult | WikiGenerationLaneInterruption, executionId: string) {
  return { event: 'wiki.generation_lane', executionId, runId, lane, packageId, version };
}

/** What a lane whose Agent ran wrote, spent and took. */
function laneMeasurements({ entries, usage, startedAt, finishedAt }: Pick<
  WikiGenerationLaneInterruption,
  'entries' | 'usage' | 'startedAt' | 'finishedAt'
>) {
  return {
    entries: entries.length,
    ...countWikiGenerationEntries(entries),
    usage,
    wallMs: finishedAt - startedAt,
  };
}

/** What a lane that ended wrote and spent, or why it did not run. */
export function logWikiGenerationLaneResult(result: WikiGenerationLaneResult, executionId: string) {
  const identity = laneIdentity(result, executionId);
  const record = result.status === 'completed'
    ? { ...identity, status: result.status, model: result.model, sdkRevision: result.sdkRevision, ...laneMeasurements(result) } as const
    : { ...identity, status: result.status, reason: result.reason, refreshed: result.refreshed } as const;
  console.info(JSON.stringify(record));
  return record;
}

/** A lane that stopped on an error; the error itself is reported as the Workflow's failure. */
export function logWikiGenerationLaneInterruption(interruption: WikiGenerationLaneInterruption, executionId: string): void {
  console.info(JSON.stringify({
    ...laneIdentity(interruption, executionId),
    status: 'interrupted',
    reason: interruption.reason,
    ...laneMeasurements(interruption),
  }));
}

/** A lane reconciliation settled after its Workflow ended, as by termination, with what its Agent spent. */
export function logWikiGenerationLaneReconciliation(input: Readonly<{
  executionId: string;
  runId: string;
  lane: number;
  reason: string;
  usage: WikiGenerationUsage;
}>): void {
  console.info(JSON.stringify({
    event: 'wiki.generation_lane',
    executionId: input.executionId,
    runId: input.runId,
    lane: input.lane,
    status: 'reconciled',
    reason: input.reason,
    usage: input.usage,
  }));
}
