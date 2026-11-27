import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { WorkshopDatabase, WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import {
  wikiGenerationOperations,
  wikiGenerationRunEntries,
  wikiGenerationRuns,
  workshopPackageReleaseEntries,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import {
  dispatchWikiGenerationLane,
  admitWikiGeneration,
  prepareWikiGeneration,
  type WikiGenerationRequest,
  type WikiGenerationStart,
  type WikiGenerationStartRuntime,
  type WikiGenerationWorkflowInput,
} from '../agent/generation';
import { wikiAgentSettingsPolicy } from '../agent/settings';
import { recordWikiGenerationRunInTransaction } from './generation-runs';

export type WikiGenerationOperation = Readonly<{
  actorProfileId: string;
  id: string;
  command: 'generate' | 'regenerate' | 'retry';
  input: unknown;
}>;

export type WikiGenerationOperationPlan<Result> = Readonly<{
  requests: readonly WikiGenerationRequest[];
  result: (starts: readonly WikiGenerationStart[]) => Result;
}>;

export type RunWikiGenerationOperation = <Result>(
  operation: WikiGenerationOperation,
  decodeResult: (value: unknown, failedWorkflows: ReadonlySet<string>) => Result,
  prepare: () => Promise<WikiGenerationOperationPlan<Result>>,
) => Promise<Result>;

export class WikiGenerationOperationConflict extends Error {}

// Entries, their release order and the operator already live in the run tables.
// Only group boundaries and the pinned settings are needed until the start is acknowledged.
const pendingLaneSchema = z.object({
  runId: z.uuid(),
  lane: z.number().int().nonnegative(),
  groupSizes: z.array(z.number().int().positive()).min(1),
  settings: wikiAgentSettingsPolicy.settingsSchema.nullable(),
});
type PendingLane = z.infer<typeof pendingLaneSchema>;
const receiptCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    // Each command decodes its result with the owning HTTP schema.
    result: z.unknown(),
    inputHash: z.string().regex(/^[0-9a-f]{64}$/u),
    pending: z.array(pendingLaneSchema),
    failedWorkflows: z.array(z.string()),
  }),
});

/** Rebuilds an undispatched lane from its original allocation, even if the package has been updated. */
async function readLane(database: Pick<WorkshopDatabase, 'select'>, pending: PendingLane) {
  const { runId, lane, groupSizes } = pending;
  const rows = await database.select({
    packageId: workshopPackages.packageId,
    releaseId: wikiGenerationRuns.releaseId,
    version: workshopPackageReleases.version,
    actorProfileId: wikiGenerationRuns.actorProfileId,
    review: wikiGenerationRuns.rewrite,
    entryId: wikiGenerationRunEntries.entryId,
    outcome: wikiGenerationRunEntries.outcome,
    reason: wikiGenerationRunEntries.reason,
  }).from(wikiGenerationRunEntries)
    .innerJoin(wikiGenerationRuns, eq(wikiGenerationRuns.runId, wikiGenerationRunEntries.runId))
    .innerJoin(workshopPackages, eq(workshopPackages.packageRecordId, wikiGenerationRuns.packageRecordId))
    .innerJoin(workshopPackageReleases, eq(workshopPackageReleases.releaseId, wikiGenerationRuns.releaseId))
    .innerJoin(workshopPackageReleaseEntries, and(
      eq(workshopPackageReleaseEntries.releaseId, wikiGenerationRuns.releaseId),
      eq(workshopPackageReleaseEntries.entryId, wikiGenerationRunEntries.entryId),
    ))
    .where(and(eq(wikiGenerationRunEntries.runId, runId), eq(wikiGenerationRunEntries.lane, lane)))
    .orderBy(workshopPackageReleaseEntries.ordinal);
  const first = rows[0];
  if (first === undefined) return 'settled'; // The operator pruned the finished run.
  if (rows.every((entry) => entry.reason === 'not_started')) return 'not_started';
  if (rows.some((entry) => entry.outcome !== 'pending')) return 'settled'; // Already started or reconciled.
  let offset = 0;
  const groups = groupSizes.map((size) => {
    const group = rows.slice(offset, offset + size).map(({ entryId }) => entryId);
    offset += size;
    return group;
  });
  if (offset !== rows.length) throw new Error('Wiki generation lane allocation no longer matches its recorded entries');
  return {
    runId, lane, groups, packageId: first.packageId, releaseId: first.releaseId, version: first.version,
    actorProfileId: first.actorProfileId, rewrite: false, ...(first.review ? { review: true as const } : {}),
  } satisfies WikiGenerationWorkflowInput;
}

/**
 * Commits the original command result and every package's run admissions together.
 * A lost response reuses the receipt before evaluating a filter, eligibility or settings.
 * Dispatch starts after commit. An interrupted delivery resumes from its original inputs.
 */
export function createRunWikiGenerationOperation(
  database: WorkshopDatabaseExecutor,
  runtime: (packageId: string) => WikiGenerationStartRuntime,
  instanceId: (lane: Readonly<{ runId: string; lane: number }>) => string,
): RunWikiGenerationOperation {
  return async ({ input, ...identity }, decodeResult, prepare) => {
    const key = canonicalJsonSha256(identity);
    const inputHash = canonicalJsonSha256(input);
    const matches = eq(wikiGenerationOperations.key, key);
    const read = async (db: Pick<WorkshopDatabase, 'select'>) => {
      const [row] = await db.select().from(wikiGenerationOperations).where(matches);
      if (row === undefined) return null;
      const receipt = receiptCodec.decode(row.receipt).data;
      if (receipt.inputHash !== inputHash) throw new WikiGenerationOperationConflict('Manual generation command target changed');
      return receipt;
    };
    const newLanes = new Map<string, WikiGenerationWorkflowInput>();
    let receipt = await database(read);
    if (receipt === null) {
      // Resolve the target and all external reads before taking any database locks.
      const plan = await prepare();
      const works: {
        index: number;
        packageId: string;
        newRunId: () => string;
        prepared: Awaited<ReturnType<typeof prepareWikiGeneration>>;
      }[] = [];
      for (const [index, request] of plan.requests.entries()) {
        const bindings = runtime(request.packageId);
        works.push({ index, packageId: request.packageId, newRunId: bindings.newRunId, prepared: await prepareWikiGeneration(request, bindings) });
      }
      receipt = await database((db) => db.transaction(async (transaction) => {
        await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
        const existing = await read(transaction);
        if (existing !== null) return existing;
        const pending: PendingLane[] = [];
        const starts: WikiGenerationStart[] = [];
        // Competing bulk commands take package locks in the same order.
        for (const work of works.sort((a, b) => a.packageId.localeCompare(b.packageId))) {
          starts[work.index] = await admitWikiGeneration(work.prepared, {
            newRunId: work.newRunId,
            recordRun: (record) => recordWikiGenerationRunInTransaction(transaction, record),
          }, async (input, settings) => {
            const id = instanceId(input);
            newLanes.set(id, input);
            pending.push({ runId: input.runId, lane: input.lane, groupSizes: input.groups.map((group) => group.length), settings });
            return id;
          });
        }
        const record = { result: plan.result(starts), pending, failedWorkflows: [], inputHash };
        await transaction.insert(wikiGenerationOperations).values({ key, receipt: receiptCodec.encode(record) });
        return record;
      }));
    }

    if (receipt.pending.length) {
      const acknowledged = new Map<string, 'delivered' | 'not_started'>();
      for (const lane of receipt.pending) {
        const id = instanceId(lane);
        const input = newLanes.get(id) ?? await database((db) => readLane(db, lane));
        if (input === 'not_started') {
          acknowledged.set(id, 'not_started');
        } else if (input === 'settled' || await dispatchWikiGenerationLane(input, lane.settings, runtime(input.packageId)) !== null) {
          acknowledged.set(id, 'delivered');
        }
        // A rejected RPC may already have started the Workflow. Keep its original inputs
        // for another delivery; only scheduled reconciliation may settle it as absent.
      }
      receipt = await database((db) => db.transaction(async (transaction) => {
        const [row] = await transaction.select().from(wikiGenerationOperations).where(matches).for('update');
        if (!row) throw new Error('The recorded Wiki generation command is missing');
        const current = receiptCodec.decode(row.receipt).data;
        const pending = current.pending.filter((lane) => {
          const id = instanceId(lane);
          const result = acknowledged.get(id);
          if (result === 'not_started') current.failedWorkflows.push(id);
          return result === undefined;
        });
        // A concurrent delivery can acknowledge a lane while this caller is waiting.
        if (pending.length === current.pending.length) return current;
        const updated = { ...current, pending };
        await transaction.update(wikiGenerationOperations).set({ receipt: receiptCodec.encode(updated) }).where(matches);
        return updated;
      }));
      if (receipt.pending.length) throw new Error('Wiki generation Workflow startup has not been acknowledged');
    }
    return decodeResult(receipt.result, new Set(receipt.failedWorkflows));
  };
}
