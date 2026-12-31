import * as Effect from 'effect/Effect';

import {
  cloudflareRulesService,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleToolkit,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafClient,
  type CloudflareWafClient,
} from '@daoyuan/cloudflare-waf/waf-client';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export type CloudflareWafSyncDependencies = CloudflareWafClient & Readonly<{
  log(message: string): void;
}>;

export function createCloudflareWafSyncDependencies(
  zoneId: string,
  packageFilter: string,
  token?: Promise<string>,
): CloudflareWafSyncDependencies {
  return {
    ...createCloudflareWafClient(zoneId, { packageFilter, token }),
    log: (message) => console.log(message),
  };
}

export type CloudflareWafSyncOptions = Readonly<{
  label: string;
  phases: readonly CloudflareWafPhase[];
  // The app's rule toolkit carries the managed refs, emergency refs, desired
  // rules, and the plan/preservation fingerprint bound to that context.
  toolkit: CloudflareWafRuleToolkit;
}>;

export type CloudflareWafSyncChange = Readonly<{
  phase: CloudflareWafPhase;
  kind: 'update' | 'add';
  ref: string;
  id?: string;
}>;

export type CloudflareWafSyncSummary = Readonly<{
  label: string;
  reusable: number;
  changes: readonly CloudflareWafSyncChange[];
  /** True only when changes were written and read back. */
  applied: boolean;
}>;

/** Planned changes by kind, for a drift outcome. */
export function cloudflareWafChangeCounts(
  summary: CloudflareWafSyncSummary,
): Readonly<{ update: number; add: number }> {
  const count = (kind: CloudflareWafSyncChange['kind']) => summary.changes.filter((change) => change.kind === kind).length;
  return { update: count('update'), add: count('add') };
}

// Cloudflare has no draft/publish lifecycle: changes converge in place, so the
// safety net is the managed-ref identity, the unmanaged-rule preservation
// fingerprint, and a full managed-set readback after applying.
export function syncCloudflareWafPhases(
  apply: boolean,
  dependencies: CloudflareWafSyncDependencies,
  options: CloudflareWafSyncOptions,
): Promise<CloudflareWafSyncSummary> {
  return runPromise(syncPhases(apply, dependencies, options));
}

const syncPhases = Effect.fn('cloudflare-waf.sync-phases')(function* (
  apply: boolean,
  dependencies: CloudflareWafSyncDependencies,
  options: CloudflareWafSyncOptions,
): Effect.fn.Return<CloudflareWafSyncSummary, unknown> {
  const { label, phases, toolkit } = options;
  /** The planner throws its refusal of live rules it cannot manage. */
  const planPhase = (phase: CloudflareWafPhase, rules: CloudflareWafRuleset['rules']) => Effect.try({
    try: () => toolkit.planCloudflareWafRules(phase, rules),
    catch: (cause) => cause,
  });
  const stages: Array<{
    phase: CloudflareWafPhase;
    ruleset: CloudflareWafRuleset | null;
    plan: CloudflareWafRulePlan;
  }> = [];
  for (const phase of phases) {
    const ruleset = yield* portStep(() => dependencies.readPhase(phase));
    stages.push({ phase, ruleset, plan: yield* planPhase(phase, ruleset?.rules ?? []) });
  }
  const reusable = stages.reduce(
    (total, { plan }) => total + plan.reuse.length,
    0,
  );
  const updates = stages.reduce(
    (total, { plan }) => total + plan.update.length,
    0,
  );
  const additions = stages.reduce(
    (total, { plan }) => total + plan.add.length,
    0,
  );
  dependencies.log(
    `${label}: ${reusable} reusable, ${updates} to update, ${additions} to add`,
  );
  const changes: CloudflareWafSyncChange[] = [];
  for (const { phase, plan } of stages) {
    for (const item of plan.update) {
      dependencies.log(`  ~ ${item.desired.ref} (${item.id})`);
      changes.push({ phase, kind: 'update', ref: item.desired.ref, id: item.id });
    }
    for (const rule of plan.add) {
      dependencies.log(`  + ${rule.ref}`);
      changes.push({ phase, kind: 'add', ref: rule.ref });
    }
  }
  const summary = { label, reusable, changes, applied: false };
  if (!apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return summary;
  }
  if (updates === 0 && additions === 0) {
    dependencies.log(`${label} already matches the repository contract.`);
    return summary;
  }

  const changed = stages.filter(
    ({ plan }) => plan.add.length > 0 || plan.update.length > 0,
  );
  // Each write is live at once, so a later failure says how much of the plan already applies.
  let written = 0;
  const write = (count: number, run: () => Promise<void>) => portStep(run, (cause) => new Error(
    `${label} stopped after ${written} of ${changes.length} changes`,
    { cause },
  )).pipe(Effect.andThen(Effect.sync(() => { written += count; })));
  for (const { phase, ruleset, plan } of changed) {
    if (!ruleset) {
      yield* write(plan.add.length, () => dependencies.createPhase(phase, plan.add));
      continue;
    }
    for (const item of plan.update) {
      yield* write(1, () => dependencies.updateRule(ruleset.id, item.id, item.desired));
    }
    for (const rule of plan.add) {
      yield* write(1, () => dependencies.addRule(ruleset.id, rule));
    }
  }

  for (const { phase, ruleset } of changed) {
    const service = cloudflareRulesService(phase);
    const readback = yield* portStep(() => dependencies.readPhase(phase));
    if (!readback) {
      return yield* Effect.fail(new Error(
        `${service} phase readback is missing after synchronization`,
      ));
    }
    if (
      toolkit.cloudflareWafPreservationFingerprint(readback.rules)
      !== toolkit.cloudflareWafPreservationFingerprint(ruleset?.rules ?? [])
    ) {
      return yield* Effect.fail(new Error(`${service} synchronization changed an unmanaged rule`));
    }
    const readbackPlan = yield* planPhase(phase, readback.rules);
    if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
      return yield* Effect.fail(new Error(
        `${service} readback does not match the repository contract: `
          + `${readbackPlan.update.length} to update and ${readbackPlan.add.length} to add after ${written} changes`,
      ));
    }
  }
  dependencies.log(`Applied and verified ${label} rules.`);
  return { ...summary, applied: true };
});
