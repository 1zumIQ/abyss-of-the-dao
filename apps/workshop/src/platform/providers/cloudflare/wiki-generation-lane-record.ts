import 'server-only';

import type {
  WikiGenerationEntryOutcome,
  WikiGenerationLaneInterruption,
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

/** A lane that stopped on an error; the error itself is reported as the Workflow's failure. */
export function logWikiGenerationLaneInterruption(interruption: WikiGenerationLaneInterruption, executionId: string): void {
  const { counts, failedByReason } = countWikiGenerationEntries(interruption.entries);
  console.info(JSON.stringify({
    event: 'wiki.generation_lane',
    executionId,
    runId: interruption.runId,
    lane: interruption.lane,
    packageId: interruption.packageId,
    version: interruption.version,
    status: 'interrupted',
    entries: interruption.entries.length,
    counts,
    failedByReason,
    usage: interruption.usage,
    wallMs: interruption.finishedAt - interruption.startedAt,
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
