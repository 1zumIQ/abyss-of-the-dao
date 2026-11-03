import {
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleToolkit,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafClient,
  type CloudflareWafClient,
} from '@daoyuan/cloudflare-waf/waf-client';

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

/** With `check`, unapplied changes are drift and fail the plan. */
export function cloudflareWafSyncOutcome(
  summary: CloudflareWafSyncSummary,
  check: boolean,
): Readonly<{ status: 'passed' | 'failed'; reason?: string }> {
  return check && summary.changes.length > 0 && !summary.applied
    ? { status: 'failed', reason: `${summary.label} has ${summary.changes.length} pending change(s)` }
    : { status: 'passed' };
}

// Cloudflare has no draft/publish lifecycle: changes converge in place, so the
// safety net is the managed-ref identity, the unmanaged-rule preservation
// fingerprint, and a full managed-set readback after applying.
export async function syncCloudflareWafPhases(
  apply: boolean,
  dependencies: CloudflareWafSyncDependencies,
  options: CloudflareWafSyncOptions,
): Promise<CloudflareWafSyncSummary> {
  const { label, phases, toolkit } = options;
  const stages: Array<{
    phase: CloudflareWafPhase;
    ruleset: CloudflareWafRuleset | null;
    plan: CloudflareWafRulePlan;
  }> = [];
  for (const phase of phases) {
    const ruleset = await dependencies.readPhase(phase);
    stages.push({
      phase,
      ruleset,
      plan: toolkit.planCloudflareWafRules(phase, ruleset?.rules ?? []),
    });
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
    dependencies.log('Cloudflare WAF already matches the repository contract.');
    return summary;
  }

  const changed = stages.filter(
    ({ plan }) => plan.add.length > 0 || plan.update.length > 0,
  );
  for (const { phase, ruleset, plan } of changed) {
    if (!ruleset) {
      await dependencies.createPhase(phase, plan.add);
      continue;
    }
    for (const item of plan.update) {
      await dependencies.updateRule(ruleset.id, item.id, item.desired);
    }
    for (const rule of plan.add) {
      await dependencies.addRule(ruleset.id, rule);
    }
  }

  for (const { phase, ruleset } of changed) {
    const readback = await dependencies.readPhase(phase);
    if (!readback) {
      throw new Error(
        'Cloudflare WAF phase readback is missing after synchronization',
      );
    }
    if (
      toolkit.cloudflareWafPreservationFingerprint(readback.rules)
      !== toolkit.cloudflareWafPreservationFingerprint(ruleset?.rules ?? [])
    ) {
      throw new Error('Cloudflare WAF synchronization changed an unmanaged rule');
    }
    const readbackPlan = toolkit.planCloudflareWafRules(
      phase,
      readback.rules,
    );
    if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
      throw new Error(
        'Cloudflare WAF readback does not match the repository contract',
      );
    }
  }
  dependencies.log(`Applied and verified ${label} rules.`);
  return { ...summary, applied: true };
}
