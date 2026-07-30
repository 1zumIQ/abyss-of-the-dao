import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolvePlatformProvider,
  type PlatformProvider,
} from '@daoyuan/schema/platform-provider';
import { z } from 'zod';

import {
  WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME,
  WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES,
  firewallPreservationFingerprint,
  planWorkshopArtifactFirewallRules,
  rawFirewallFingerprint,
  type FirewallConfiguration,
  type FirewallRule,
} from './artifact-firewall-config';
import {
  createCloudflareWafClient,
  type CloudflareWafClient,
} from './cloudflare-waf-client';
import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafPreservationFingerprint,
  createCloudflareWafRules,
  planCloudflareWafRules,
  type CloudflareWafPhase,
  type CloudflareWafRulePlan,
  type CloudflareWafRuleset,
} from './cloudflare-waf-rules';

export type FirewallOverview = Readonly<{
  active: FirewallConfiguration;
  draft: FirewallConfiguration | null;
}>;

const conditionSchema = z.object({
  type: z.string(),
  op: z.string(),
  value: z.union([z.string(), z.array(z.string())]).optional(),
  key: z.string().optional(),
  neg: z.boolean().optional(),
}).loose();
const ruleSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  active: z.boolean(),
  conditionGroup: z.array(z.object({
    conditions: z.array(conditionSchema),
  }).loose()),
  action: z.object({
    mitigate: z.object({
      action: z.string(),
      rateLimit: z.object({
        algo: z.string(),
        window: z.number(),
        limit: z.number(),
        keys: z.array(z.string()),
        action: z.string(),
      }).loose().nullable().optional(),
    }).loose(),
  }).loose(),
}).loose();
const configurationSchema = z.object({
  rules: z.array(ruleSchema),
}).loose();
const initialManagedRuleChangesSchema = z.array(z.object({
  action: z.literal('rules.insert'),
  value: z.object({
    name: z.string(),
  }).loose(),
}).loose()).length(WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.size);
const overviewSchema = z.object({
  active: configurationSchema.nullable(),
  draft: configurationSchema.nullable(),
}).transform(({ active, draft }) => ({
  active: active ?? { rules: [] },
  draft,
}));

export function decodeFirewallOverview(input: unknown): FirewallOverview {
  return overviewSchema.parse(input) as FirewallOverview;
}

export type FirewallSyncDependencies = Readonly<{
  readOverview(): Promise<FirewallOverview>;
  addRule(rule: FirewallRule): Promise<void>;
  editRule(id: string, rule: FirewallRule): Promise<void>;
  publish(): Promise<void>;
  log(message: string): void;
}>;

function readVercelJson(args: readonly string[]): unknown {
  const output = execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(output) as unknown;
}

function vercel(args: readonly string[]): void {
  execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}

export function createVercelFirewallSyncDependencies(): FirewallSyncDependencies {
  return {
    readOverview: async () => decodeFirewallOverview(
      readVercelJson(['firewall', 'overview', '--json']),
    ),
    addRule: async (rule) => vercel([
      'firewall',
      'rules',
      'add',
      '--json',
      JSON.stringify(rule),
      '--yes',
    ]),
    editRule: async (id, rule) => vercel([
      'firewall',
      'rules',
      'edit',
      id,
      '--json',
      JSON.stringify(rule),
      '--yes',
    ]),
    publish: async () => vercel(['firewall', 'publish', '--yes']),
    log: (message) => console.log(message),
  };
}

const defaultDependencies: FirewallSyncDependencies =
  createVercelFirewallSyncDependencies();

export type CloudflareWafSyncDependencies = CloudflareWafClient & Readonly<{
  log(message: string): void;
}>;

export function createCloudflareWafSyncDependencies(
  zoneId: string,
): CloudflareWafSyncDependencies {
  return {
    ...createCloudflareWafClient(zoneId),
    log: (message) => console.log(message),
  };
}

function isEmergencyName(name: string): boolean {
  return name === WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME.preview
    || name === WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME.production;
}

function isSyntheticEmptyConfiguration(
  configuration: FirewallConfiguration,
): boolean {
  return configuration.rules.length === 0
    && Object.keys(configuration).every((key) => key === 'rules');
}

function assertInitialManagedRuleDraft(
  configuration: FirewallConfiguration,
): void {
  const changes = initialManagedRuleChangesSchema.safeParse(
    configuration.changes,
  );
  const changedRuleNames = changes.success
    ? new Set(changes.data.map(({ value }) => value.name))
    : null;
  if (
    changedRuleNames === null
    || changedRuleNames.size !== WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.size
    || [...WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES].some(
      (name) => !changedRuleNames.has(name),
    )
    || configuration.rules.length !== WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.size
    || configuration.rules.some(
      ({ name }) => !WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.has(name),
    )
  ) {
    throw new Error(
      'The initial Firewall draft contains an unrelated change',
    );
  }
}

export function assertArtifactFirewallMigrationPreserved(
  before: FirewallConfiguration,
  after: FirewallConfiguration,
): void {
  if (isSyntheticEmptyConfiguration(before)) {
    assertInitialManagedRuleDraft(after);
    return;
  }
  if (
    firewallPreservationFingerprint(before)
    !== firewallPreservationFingerprint(after)
  ) {
    throw new Error(
      'A pre-existing Firewall setting or unrelated rule changed unexpectedly',
    );
  }
  for (let index = 0; index < before.rules.length; index += 1) {
    const existing = before.rules[index]!;
    if (!existing.id) {
      throw new Error(
        `A pre-existing Firewall rule is missing its ID: ${existing.name}`,
      );
    }
    const migrated = after.rules[index];
    if (migrated?.id !== existing.id) {
      throw new Error('A pre-existing Firewall rule changed priority unexpectedly');
    }
    if (
      WORKSHOP_ARTIFACT_FIREWALL_RULE_NAMES.has(existing.name)
      && migrated.name !== existing.name
    ) {
      throw new Error('A managed artifact Firewall rule changed identity');
    }
    if (isEmergencyName(existing.name) && migrated.active !== existing.active) {
      throw new Error(
        'Structural Firewall synchronization changed emergency state',
      );
    }
  }
}

function planComplete(
  plan: ReturnType<typeof planWorkshopArtifactFirewallRules>,
): boolean {
  return plan.add.length === 0 && plan.update.length === 0;
}

export async function syncWorkshopArtifactFirewall(
  apply: boolean,
  dependencies: FirewallSyncDependencies = defaultDependencies,
): Promise<void> {
  const initial = await dependencies.readOverview();
  if (initial.draft !== null) {
    throw new Error(
      'Firewall has unpublished draft changes; they were left untouched',
    );
  }
  const before = initial.active;
  const plan = planWorkshopArtifactFirewallRules(before.rules);
  dependencies.log(
    `Workshop artifact Firewall: ${plan.reuse.length} reusable, `
      + `${plan.update.length} to update, ${plan.add.length} to add`,
  );
  for (const item of plan.update) {
    dependencies.log(`  ~ ${item.desired.name} (${item.id})`);
  }
  for (const rule of plan.add) dependencies.log(`  + ${rule.name}`);
  if (!apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return;
  }
  if (planComplete(plan)) {
    dependencies.log('Firewall already matches the repository contract.');
    return;
  }

  for (const item of plan.update) {
    await dependencies.editRule(item.id, item.desired);
  }
  for (const rule of plan.add) await dependencies.addRule(rule);

  const staged = await dependencies.readOverview();
  if (
    rawFirewallFingerprint(staged.active)
    !== rawFirewallFingerprint(before)
  ) {
    throw new Error('Active Firewall changed while staging');
  }
  if (staged.draft === null) {
    throw new Error('Firewall changes were not staged as a draft');
  }
  const stagedPlan = planWorkshopArtifactFirewallRules(staged.draft.rules);
  if (!planComplete(stagedPlan)) {
    throw new Error('Firewall draft does not match the repository contract');
  }
  assertArtifactFirewallMigrationPreserved(before, staged.draft);
  await dependencies.publish();

  const readback = await dependencies.readOverview();
  if (readback.draft !== null) {
    throw new Error('Firewall still has unpublished changes after publish');
  }
  if (!planComplete(planWorkshopArtifactFirewallRules(readback.active.rules))) {
    throw new Error('Published Firewall is missing required rules');
  }
  assertArtifactFirewallMigrationPreserved(staged.draft, readback.active);
  dependencies.log('Published and verified all four artifact Firewall rules.');
}

// Cloudflare has no draft/publish lifecycle: changes converge in place, so
// the safety net is the managed-ref identity, the unmanaged-rule preservation
// fingerprint, and a full managed-set readback after applying.
export async function syncWorkshopArtifactCloudflareWaf(
  apply: boolean,
  dependencies: CloudflareWafSyncDependencies,
): Promise<void> {
  const phases: readonly CloudflareWafPhase[] = [
    CLOUDFLARE_WAF_PHASES.custom,
    CLOUDFLARE_WAF_PHASES.ratelimit,
  ];
  const desired = createCloudflareWafRules();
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
      plan: planCloudflareWafRules(phase, ruleset?.rules ?? [], desired),
    });
  }
  const reusable = stages.reduce((total, { plan }) => total + plan.reuse.length, 0);
  const updates = stages.reduce((total, { plan }) => total + plan.update.length, 0);
  const additions = stages.reduce((total, { plan }) => total + plan.add.length, 0);
  dependencies.log(
    `Workshop artifact Cloudflare WAF: ${reusable} reusable, `
      + `${updates} to update, ${additions} to add`,
  );
  for (const { plan } of stages) {
    for (const item of plan.update) {
      dependencies.log(`  ~ ${item.desired.ref} (${item.id})`);
    }
    for (const rule of plan.add) dependencies.log(`  + ${rule.ref}`);
  }
  if (!apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return;
  }
  if (updates === 0 && additions === 0) {
    dependencies.log('Cloudflare WAF already matches the repository contract.');
    return;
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
      cloudflareWafPreservationFingerprint(readback.rules)
      !== cloudflareWafPreservationFingerprint(ruleset?.rules ?? [])
    ) {
      throw new Error('Cloudflare WAF synchronization changed an unmanaged rule');
    }
    const readbackPlan = planCloudflareWafRules(phase, readback.rules, desired);
    if (readbackPlan.add.length > 0 || readbackPlan.update.length > 0) {
      throw new Error(
        'Cloudflare WAF readback does not match the repository contract',
      );
    }
  }
  dependencies.log('Applied and verified all four artifact Cloudflare WAF rules.');
}

type ArtifactFirewallProviderRequest = Readonly<{
  apply: boolean;
  zoneId: string | undefined;
}>;

type ArtifactFirewallProviderHandlers = Readonly<
  Record<
    PlatformProvider,
    (request: ArtifactFirewallProviderRequest) => Promise<void>
  >
>;

const defaultArtifactFirewallProviderHandlers:
  ArtifactFirewallProviderHandlers = Object.freeze({
  cloudflare: async ({ apply, zoneId }) => {
    if (!zoneId?.trim()) {
      throw new Error(
        'Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID',
      );
    }
    await syncWorkshopArtifactCloudflareWaf(
      apply,
      createCloudflareWafSyncDependencies(zoneId.trim()),
    );
  },
  vercel: async ({ apply, zoneId }) => {
    if (zoneId) {
      throw new Error(
        '--zone-id is only valid with DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare',
      );
    }
    await syncWorkshopArtifactFirewall(apply);
  },
});

export async function runWorkshopArtifactFirewallSync(
  apply: boolean,
  zoneId: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
  handlers: ArtifactFirewallProviderHandlers =
    defaultArtifactFirewallProviderHandlers,
): Promise<void> {
  const provider = resolvePlatformProvider(
    env,
    'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
  );
  await handlers[provider]({ apply, zoneId });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let apply = false;
  let zoneId = process.env.CLOUDFLARE_ZONE_ID ?? '';
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--apply') {
      apply = true;
    } else if (argument === '--zone-id') {
      const value = args[index + 1];
      if (!value) throw new Error('Missing value for --zone-id');
      zoneId = value;
      index += 1;
    } else if (argument?.startsWith('--zone-id=')) {
      zoneId = argument.slice('--zone-id='.length);
    } else {
      throw new Error(
        'Usage: DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=<vercel|cloudflare> '
          + 'pnpm sync:artifact:waf [--apply] [--zone-id <zone-id>]',
      );
    }
  }
  await runWorkshopArtifactFirewallSync(apply, zoneId.trim() || undefined);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
