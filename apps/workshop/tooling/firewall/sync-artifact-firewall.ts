import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolvePlatformProvider,
  type PlatformProvider,
} from '@daoyuan/schema/platform-provider';
import { parseCliOptions } from '@daoyuan/cli/parse';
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
import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncOptions,
} from '@daoyuan/cloudflare-waf/sync';
import {
  cloudflareWafToolkit,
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

export const WORKSHOP_PACKAGE_FILTER = '@daoyuan/workshop';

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

export const artifactCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Workshop artifact Cloudflare WAF',
  phases: [
    CLOUDFLARE_WAF_PHASES.custom,
    CLOUDFLARE_WAF_PHASES.ratelimit,
  ],
  toolkit: cloudflareWafToolkit,
};

const defaultArtifactFirewallProviderHandlers:
  ArtifactFirewallProviderHandlers = Object.freeze({
  cloudflare: async ({ apply, zoneId }) => {
    if (!zoneId?.trim()) {
      throw new Error(
        'Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID',
      );
    }
    await syncCloudflareWafPhases(
      apply,
      createCloudflareWafSyncDependencies(zoneId.trim(), WORKSHOP_PACKAGE_FILTER),
      artifactCloudflareWafScope,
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
  const options = parseCliOptions({
    name: 'sync:artifact:waf',
    args: process.argv.slice(2),
    options: ['--apply', '--zone-id <zoneId>'],
    unknownError: 'Usage: DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=<vercel|cloudflare> '
      + 'pnpm sync:artifact:waf [--apply] [--zone-id <zone-id>]',
  });
  const zoneId = typeof options.zoneId === 'string' && options.zoneId.length > 0
    ? options.zoneId
    : process.env.CLOUDFLARE_ZONE_ID ?? '';
  await runWorkshopArtifactFirewallSync(options.apply === true, zoneId.trim() || undefined);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
