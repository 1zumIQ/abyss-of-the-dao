import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import {
  resolvePlatformProvider,
  type PlatformProvider,
} from '@daoyuan/schema/platform-provider';
import { parseCliOptions } from '@daoyuan/cli/parse';
import { z } from 'zod';
import {
  APPLAUSE_FIREWALL_RULES,
  APPLAUSE_FIREWALL_RULE_NAMES,
  firewallPreservationFingerprint,
  firewallRuleFingerprint,
  planApplauseFirewallRules,
  rawFirewallFingerprint,
  type FirewallConfiguration,
  type FirewallRule,
} from './applause-firewall-config';
import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncOptions,
} from '@daoyuan/cloudflare-waf/sync';
import {
  cloudflareWafToolkit,
} from './cloudflare-waf-rules';

export type FirewallConfig = FirewallConfiguration;

export type FirewallOverview = {
  active: FirewallConfig;
  draft: FirewallConfig | null;
};

const firewallConditionSchema = z.object({
  type: z.string(),
  op: z.string(),
  value: z.union([z.string(), z.array(z.string())]).optional(),
  key: z.string().optional(),
  neg: z.boolean().optional(),
}).loose();

const firewallRuleSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  active: z.boolean(),
  conditionGroup: z.array(z.object({
    conditions: z.array(firewallConditionSchema),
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

// Firewall sync must preserve third-party fields it does not own, so these
// schemas validate known invariants while deliberately retaining extensions.
const firewallOverviewSchema: z.ZodType<FirewallOverview> = z.object({
  active: z.object({ rules: z.array(firewallRuleSchema) }).loose(),
  draft: z.object({ rules: z.array(firewallRuleSchema) }).loose().nullable(),
});

export type FirewallSyncDependencies = {
  readOverview(): Promise<FirewallOverview>;
  addRule(rule: FirewallRule): Promise<void>;
  editRule(id: string, rule: FirewallRule): Promise<void>;
  publish(): Promise<void>;
  discard(): Promise<void>;
  log(message: string): void;
};

function readVercelJson(args: string[]): unknown {
  const output = execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(output) as unknown;
}

function vercel(args: string[]): void {
  execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}

function readOverview(): Promise<FirewallOverview> {
  return Promise.resolve(firewallOverviewSchema.parse(
    readVercelJson(['firewall', 'overview', '--json']),
  ));
}

const defaultDependencies: FirewallSyncDependencies = {
  readOverview,
  addRule: async (rule) => {
    vercel(['firewall', 'rules', 'add', '--json', JSON.stringify(rule), '--yes']);
  },
  editRule: async (id, rule) => {
    vercel([
      'firewall', 'rules', 'edit', id,
      '--json', JSON.stringify(rule),
      '--yes',
    ]);
  },
  publish: async () => vercel(['firewall', 'publish', '--yes']),
  discard: async () => vercel(['firewall', 'discard', '--yes']),
  log: (message) => console.log(message),
};

const WIKI_PACKAGE_FILTER = '@daoyuan/wiki';

export const applauseCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Applause Cloudflare WAF',
  phases: [
    CLOUDFLARE_WAF_PHASES.custom,
    CLOUDFLARE_WAF_PHASES.ratelimit,
  ],
  toolkit: cloudflareWafToolkit,
};

export function assertFirewallMigrationPreserved(
  before: FirewallConfig,
  after: FirewallConfig,
): void {
  if (firewallPreservationFingerprint(before) !== firewallPreservationFingerprint(after)) {
    throw new Error('A pre-existing Firewall setting or rule changed unexpectedly');
  }
  for (let index = 0; index < before.rules.length; index += 1) {
    const existing = before.rules[index];
    if (!existing.id) {
      throw new Error(`A pre-existing Firewall rule is missing its ID: ${existing.name}`);
    }
    if (after.rules[index]?.id !== existing.id) {
      throw new Error('A pre-existing Firewall rule changed priority unexpectedly');
    }
    if (
      APPLAUSE_FIREWALL_RULE_NAMES.has(existing.name)
      && after.rules[index]?.name !== existing.name
    ) {
      throw new Error('A managed applause Firewall rule changed identity unexpectedly');
    }
  }
}

function existingRuleMatchesAllowedDraftState(
  current: FirewallRule,
  staged: FirewallRule,
): boolean {
  if (!current.id || staged.id !== current.id) return false;
  if (!APPLAUSE_FIREWALL_RULE_NAMES.has(current.name)) {
    return rawFirewallFingerprint(staged) === rawFirewallFingerprint(current);
  }
  if (staged.name !== current.name) return false;
  const desired = APPLAUSE_FIREWALL_RULES.find((rule) => rule.name === current.name);
  if (!desired) return false;
  const stagedFingerprint = firewallRuleFingerprint(staged);
  return stagedFingerprint === firewallRuleFingerprint(current)
    || stagedFingerprint === firewallRuleFingerprint(desired);
}

function canSafelyDiscardApplauseDraft(
  before: FirewallConfig,
  draft: FirewallConfig,
  plan: ReturnType<typeof planApplauseFirewallRules>,
): boolean {
  try {
    if (firewallPreservationFingerprint(before) !== firewallPreservationFingerprint(draft)) {
      return false;
    }

    const additions = new Map(plan.add.map((rule) => [rule.name, rule]));
    const seenAdditions = new Set<string>();
    let beforeIndex = 0;
    for (const stagedRule of draft.rules) {
      const current = before.rules[beforeIndex];
      if (current?.id && stagedRule.id === current.id) {
        if (!existingRuleMatchesAllowedDraftState(current, stagedRule)) return false;
        beforeIndex += 1;
        continue;
      }

      const desiredAddition = additions.get(stagedRule.name);
      if (
        !desiredAddition
        || !stagedRule.id
        || seenAdditions.has(stagedRule.name)
        || firewallRuleFingerprint(stagedRule) !== firewallRuleFingerprint(desiredAddition)
      ) {
        return false;
      }
      seenAdditions.add(stagedRule.name);
    }
    return beforeIndex === before.rules.length;
  } catch {
    return false;
  }
}

function assertActiveConfigUnchanged(before: FirewallConfig, active: FirewallConfig): void {
  if (rawFirewallFingerprint(before) !== rawFirewallFingerprint(active)) {
    throw new Error('Active Firewall configuration changed while staging');
  }
}

function planIsComplete(plan: ReturnType<typeof planApplauseFirewallRules>): boolean {
  return plan.add.length === 0 && plan.update.length === 0;
}

export async function syncApplauseFirewall(
  apply: boolean,
  dependencies: FirewallSyncDependencies = defaultDependencies,
): Promise<void> {
  const beforeOverview = await dependencies.readOverview();
  if (!beforeOverview.active || !Array.isArray(beforeOverview.active.rules)) {
    throw new Error('Vercel returned an invalid Firewall overview');
  }
  if (beforeOverview.draft !== null) {
    throw new Error('Firewall has unrelated unpublished draft changes; publish or discard them first');
  }

  const before = beforeOverview.active;
  const plan = planApplauseFirewallRules(before.rules);
  dependencies.log(
    `Applause Firewall: ${plan.reuse.length} reusable, ${plan.update.length} to update, ${plan.add.length} to add`,
  );
  for (const item of plan.update) dependencies.log(`  ~ ${item.desired.name} (${item.id})`);
  for (const rule of plan.add) dependencies.log(`  + ${rule.name}`);
  if (!apply) {
    dependencies.log('Dry run only. Re-run with --apply to stage, verify, and publish atomically.');
    return;
  }
  if (planIsComplete(plan)) {
    dependencies.log('Firewall already matches the repository contract.');
    return;
  }

  let stagingStarted = false;
  let published = false;
  try {
    for (const item of plan.update) {
      stagingStarted = true;
      await dependencies.editRule(item.id, item.desired);
    }
    for (const rule of plan.add) {
      stagingStarted = true;
      await dependencies.addRule(rule);
    }

    const stagedOverview = await dependencies.readOverview();
    assertActiveConfigUnchanged(before, stagedOverview.active);
    if (stagedOverview.draft === null) {
      throw new Error('Firewall changes were not staged as a draft');
    }
    const draftPlan = planApplauseFirewallRules(stagedOverview.draft.rules);
    if (!planIsComplete(draftPlan)) throw new Error('Firewall draft is missing required changes');
    assertFirewallMigrationPreserved(before, stagedOverview.draft);

    await dependencies.publish();
    published = true;
  } catch (error) {
    if (!published && stagingStarted) {
      try {
        const current = await dependencies.readOverview();
        const activePlan = planApplauseFirewallRules(current.active.rules);
        if (current.draft === null && planIsComplete(activePlan)) {
          assertFirewallMigrationPreserved(before, current.active);
          published = true;
        } else if (current.draft !== null) {
          if (canSafelyDiscardApplauseDraft(before, current.draft, plan)) {
            await dependencies.discard();
          } else {
            dependencies.log(
              'Firewall draft contains unproven changes and was preserved for manual review.',
            );
          }
        }
      } catch {
        // Preserve the original failure. The next dry run will expose any remaining draft.
      }
    }
    if (!published) throw error;
  }

  const after = await dependencies.readOverview();
  if (after.draft !== null) throw new Error('Firewall still has unpublished changes after publish');
  const finalPlan = planApplauseFirewallRules(after.active.rules);
  if (!planIsComplete(finalPlan)) throw new Error('Published Firewall is missing required rules');
  assertFirewallMigrationPreserved(before, after.active);
  dependencies.log('Published and verified all five applause Firewall rules.');
}

type ApplauseFirewallProviderRequest = Readonly<{
  apply: boolean;
  zoneId: string | undefined;
}>;

type ApplauseFirewallProviderHandlers = Readonly<
  Record<
    PlatformProvider,
    (request: ApplauseFirewallProviderRequest) => Promise<void>
  >
>;

const defaultApplauseFirewallProviderHandlers:
  ApplauseFirewallProviderHandlers = Object.freeze({
  cloudflare: async ({ apply, zoneId }) => {
    if (!zoneId?.trim()) {
      throw new Error('Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID');
    }
    await syncCloudflareWafPhases(
      apply,
      createCloudflareWafSyncDependencies(zoneId.trim(), WIKI_PACKAGE_FILTER),
      applauseCloudflareWafScope,
    );
  },
  vercel: async ({ apply, zoneId }) => {
    if (zoneId) {
      throw new Error(
        '--zone-id is only valid with DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
      );
    }
    await syncApplauseFirewall(apply);
  },
});

export async function runApplauseFirewallSync(
  apply: boolean,
  zoneId: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
  handlers: ApplauseFirewallProviderHandlers =
    defaultApplauseFirewallProviderHandlers,
): Promise<void> {
  const provider = resolvePlatformProvider(env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  await handlers[provider]({ apply, zoneId });
}

async function main(): Promise<void> {
  const options = parseCliOptions({
    name: 'sync:applause:waf',
    args: process.argv.slice(2),
    options: ['--apply', '--zone-id <zoneId>'],
    unknownError: 'Usage: DAOYUAN_WIKI_PLATFORM_PROVIDER=<vercel|cloudflare> '
      + 'pnpm sync:applause:waf [--apply] [--zone-id <zone-id>]',
  });
  const zoneId = typeof options.zoneId === 'string' && options.zoneId.length > 0
    ? options.zoneId
    : process.env.CLOUDFLARE_ZONE_ID ?? '';
  await runApplauseFirewallSync(options.apply === true, zoneId.trim() || undefined);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
