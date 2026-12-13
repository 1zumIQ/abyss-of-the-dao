import { readFile, writeFile } from 'node:fs/promises';

import { formatJsonArtifact } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';

import { appSchema, targetSchema } from '@daoyuan/response-store-tooling/cloudflare';
import { isVersionId, type Inventory } from '@daoyuan/response-store-tooling/retention';

/** The reviewed plan preview writes and apply re-checks before deleting. */
const versionIdSchema = z.string().refine(isVersionId, 'Expected a Worker version ID');
export const retentionPlanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  app: appSchema,
  target: targetSchema,
  worker: z.string(),
  bucket: z.string(),
  generatedAt: z.iso.datetime(),
  policy: z.strictObject({
    rollbackDepth: z.number().int().nonnegative(),
    retain: z.array(versionIdSchema),
    settleMs: z.number().int().nonnegative(),
  }),
  inventory: z.unknown(),
  retire: z.array(z.strictObject({ versionId: versionIdSchema, layouts: z.array(z.string()) })),
});
export type RetentionPlan = z.infer<typeof retentionPlanSchema>;

export type RetentionCredentials = Readonly<{ accountId: string; token: string }>;

export const readRetentionPlan = Effect.fn('response-store.read-retention-plan')(function* (path: string): Effect.fn.Return<RetentionPlan, unknown> {
  const source = yield* portStep(() => readFile(path, 'utf8'));
  return yield* Effect.try({
    try: () => retentionPlanSchema.parse(JSON.parse(source) as unknown),
    catch: (error) => error,
  });
});

/** Creates the plan file; an existing file is never overwritten. */
export const writeRetentionPlan = (path: string, plan: RetentionPlan): Effect.Effect<void, unknown> => portStep(
  () => writeFile(path, formatJsonArtifact(plan), { flag: 'wx' }),
).pipe(Effect.withSpan('response-store.write-retention-plan'));

/** Per-class prefix totals; counts are lower bounds when a listing was bounded. */
export function summarizeInventory(inventory: Inventory) {
  const classes: Record<string, { versions: number; objects: number; bytes: number }> = {};
  for (const prefix of inventory.prefixes) {
    const total = classes[prefix.class] ??= { versions: 0, objects: 0, bytes: 0 };
    total.versions += 1;
    total.objects += prefix.objects;
    total.bytes += prefix.bytes;
  }
  return {
    currentDeployment: inventory.currentDeployment,
    classes,
    looseObjects: inventory.looseObjects.length,
    lowerBound: inventory.prefixes.some(({ complete }) => !complete),
  };
}

/** The human-readable inventory table the legacy command prints. */
export function formatInventory(inventory: Inventory): string[] {
  const lines = [`Current deployment ${inventory.currentDeployment.createdOn}: ${
    inventory.currentDeployment.versionIds.join(', ')
  }`];
  for (const prefix of inventory.prefixes) {
    lines.push([
      prefix.class.padEnd(18),
      prefix.prefix,
      `${prefix.objects}${prefix.complete ? '' : '+'} objects`,
      `${prefix.bytes}${prefix.complete ? '' : '+'} bytes`,
      prefix.layouts.join(',') || '-',
      prefix.reason,
    ].join('  '));
  }
  for (const key of inventory.looseObjects) lines.push(`${'unknown'.padEnd(18)}  ${key}  (outside a version prefix)`);
  const retired = inventory.prefixes.filter((prefix) => prefix.class === 'retired');
  lines.push(`Retired: ${retired.length} versions, ${
    retired.reduce((total, { objects }) => total + objects, 0)
  } objects, ${retired.reduce((total, { bytes }) => total + bytes, 0)} bytes${
    retired.some(({ complete }) => !complete) ? ' (lower bound: listing was bounded)' : ''
  }.`);
  return lines;
}
