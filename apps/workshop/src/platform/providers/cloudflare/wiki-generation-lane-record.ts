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
export function countWikiGenerationEntries(entries: readonly WikiGenerationEntryOutcome[]) {
  const counts: Record<string, number> = {};
  const failedByReason: Record<string, number> = {};
  for (const entry of entries) {
    counts[entry.status] = (counts[entry.status] ?? 0) + 1;
    if (entry.status === 'failed') failedByReason[entry.reason] = (failedByReason[entry.reason] ?? 0) + 1;
  }
  return { counts, failedByReason };
}

type LaneIdentity = Pick<WikiGenerationLaneResult, 'runId' | 'lane' | 'packageId' | 'version'>;

function laneIdentity({ runId, lane, packageId, version }: LaneIdentity, executionId: string) {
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
export function logWikiGenerationLaneResult(result: WikiGenerationLaneResult, executionId: string): void {
  console.info(JSON.stringify({
    ...laneIdentity(result, executionId),
    status: result.status,
    ...(result.status === 'completed'
      ? { model: result.model, sdkRevision: result.sdkRevision, ...laneMeasurements(result) }
      : { reason: result.reason, refreshed: result.refreshed }),
  }));
}

/** A lane that stopped on an error; the error itself is reported as the Workflow's failure. */
export function logWikiGenerationLaneInterruption(interruption: WikiGenerationLaneInterruption, executionId: string): void {
  console.info(JSON.stringify({
    ...laneIdentity(interruption, executionId),
    status: 'interrupted',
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
