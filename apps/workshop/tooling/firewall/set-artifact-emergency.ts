import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolvePlatformProvider,
  type PlatformProvider,
} from '@daoyuan/schema/platform-provider';

import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafDesiredRule,
  type CloudflareWafRuleset,
} from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafSyncDependencies,
  type CloudflareWafSyncDependencies,
} from '@daoyuan/cloudflare-waf/sync';

import {
  WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME,
  desiredEmergencyRule,
  firewallPreservationFingerprint,
  firewallRuleFingerprint,
  rawFirewallFingerprint,
  type FirewallConfiguration,
  type FirewallRule,
} from './artifact-firewall-config';
import {
  CLOUDFLARE_WAF_EMERGENCY_RULE_REF,
  cloudflareWafPreservationFingerprint,
  cloudflareWafRuleFingerprint,
  decodeManagedCloudflareWafRule,
  desiredCloudflareWafEmergencyRule,
} from './cloudflare-waf-rules';
import {
  createVercelFirewallSyncDependencies,
  WORKSHOP_PACKAGE_FILTER,
  type FirewallOverview,
} from './sync-artifact-firewall';

type ArtifactEnvironment = keyof typeof WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME;

export type ArtifactEmergencyDependencies = Readonly<{
  readOverview(): Promise<FirewallOverview>;
  editRule(id: string, rule: FirewallRule): Promise<void>;
  publish(): Promise<void>;
  log(message: string): void;
}>;

const defaultDependencies: ArtifactEmergencyDependencies =
  createVercelFirewallSyncDependencies();

function targetRule(
  config: FirewallConfiguration,
  environment: ArtifactEnvironment,
  exactRuleId: string,
): Readonly<{ index: number; rule: FirewallRule }> {
  const name = WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME[environment];
  const matches = config.rules
    .map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => rule.name === name);
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one ${environment} emergency rule`);
  }
  const match = matches[0]!;
  if (!match.rule.id || match.rule.id !== exactRuleId) {
    throw new Error('Emergency Firewall rule ID does not match the operator input');
  }
  if (
    firewallRuleFingerprint(match.rule)
    !== firewallRuleFingerprint(
      desiredEmergencyRule(environment, match.rule.active),
    )
  ) {
    throw new Error('Emergency Firewall rule structure has drifted');
  }
  return match;
}

function assertOnlyEmergencyChanged(
  before: FirewallConfiguration,
  after: FirewallConfiguration,
  targetIndex: number,
  desired: FirewallRule,
): void {
  if (
    firewallPreservationFingerprint(before)
    !== firewallPreservationFingerprint(after)
    || after.rules.length !== before.rules.length
  ) {
    throw new Error('Emergency update changed unrelated Firewall state');
  }
  before.rules.forEach((current, index) => {
    const next = after.rules[index];
    if (!current.id || next?.id !== current.id) {
      throw new Error('Emergency update changed Firewall rule priority');
    }
    if (index === targetIndex) {
      if (firewallRuleFingerprint(next) !== firewallRuleFingerprint(desired)) {
        throw new Error('Emergency rule readback does not match the target state');
      }
    } else if (
      rawFirewallFingerprint(next) !== rawFirewallFingerprint(current)
    ) {
      throw new Error('Emergency update changed another Firewall rule');
    }
  });
}

export async function setWorkshopArtifactEmergency(
  input: Readonly<{
    environment: ArtifactEnvironment;
    active: boolean;
    exactRuleId: string;
    apply: boolean;
  }>,
  dependencies: ArtifactEmergencyDependencies = defaultDependencies,
): Promise<void> {
  const initial = await dependencies.readOverview();
  if (initial.draft !== null) {
    throw new Error(
      'Firewall has unpublished draft changes; they were left untouched',
    );
  }
  const target = targetRule(
    initial.active,
    input.environment,
    input.exactRuleId,
  );
  const desired = desiredEmergencyRule(input.environment, input.active);
  dependencies.log(
    `Workshop artifact ${input.environment} emergency stop: `
      + `${target.rule.active ? 'active' : 'inactive'} -> `
      + `${input.active ? 'active' : 'inactive'} (${input.exactRuleId})`,
  );
  if (!input.apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return;
  }
  if (target.rule.active === input.active) {
    dependencies.log('Emergency rule already has the requested state.');
    return;
  }

  await dependencies.editRule(input.exactRuleId, desired);
  const staged = await dependencies.readOverview();
  if (
    rawFirewallFingerprint(staged.active)
    !== rawFirewallFingerprint(initial.active)
  ) {
    throw new Error('Active Firewall changed while staging emergency state');
  }
  if (staged.draft === null) {
    throw new Error('Emergency Firewall change was not staged');
  }
  assertOnlyEmergencyChanged(
    initial.active,
    staged.draft,
    target.index,
    desired,
  );
  await dependencies.publish();

  const readback = await dependencies.readOverview();
  if (readback.draft !== null) {
    throw new Error('Firewall still has unpublished changes after publish');
  }
  assertOnlyEmergencyChanged(
    initial.active,
    readback.active,
    target.index,
    desired,
  );
  dependencies.log('Emergency Firewall state was published and verified.');
}

export type CloudflareWafEmergencyDependencies = Pick<
  CloudflareWafSyncDependencies,
  'readPhase' | 'updateRule' | 'log'
>;

function assertOnlyCloudflareEmergencyChanged(
  before: CloudflareWafRuleset,
  after: CloudflareWafRuleset,
  ref: string,
  desired: CloudflareWafDesiredRule,
): void {
  if (
    cloudflareWafPreservationFingerprint(before.rules)
    !== cloudflareWafPreservationFingerprint(after.rules)
    || after.rules.length !== before.rules.length
  ) {
    throw new Error('Emergency update changed unrelated Cloudflare WAF state');
  }
  before.rules.forEach((current, index) => {
    const next = after.rules[index];
    if (!current.id || next?.id !== current.id) {
      throw new Error('Emergency update changed Cloudflare WAF rule priority');
    }
    if (current.ref === ref) {
      const readback = decodeManagedCloudflareWafRule(
        CLOUDFLARE_WAF_PHASES.custom,
        next,
        ref,
      );
      if (
        cloudflareWafRuleFingerprint(readback)
        !== cloudflareWafRuleFingerprint(desired)
      ) {
        throw new Error('Emergency rule readback does not match the target state');
      }
    } else if (
      rawFirewallFingerprint(next) !== rawFirewallFingerprint(current)
    ) {
      throw new Error('Emergency update changed another Cloudflare WAF rule');
    }
  });
}

export type WorkshopArtifactEmergencySummary = Readonly<{
  ref: string;
  previousActive: boolean;
  requestedActive: boolean;
  /** True only when the rule was written and read back. */
  changed: boolean;
}>;

export async function setWorkshopArtifactCloudflareEmergency(
  input: Readonly<{
    environment: ArtifactEnvironment;
    active: boolean;
    apply: boolean;
  }>,
  dependencies: CloudflareWafEmergencyDependencies,
): Promise<WorkshopArtifactEmergencySummary> {
  const ref = CLOUDFLARE_WAF_EMERGENCY_RULE_REF[input.environment];
  const ruleset = await dependencies.readPhase(CLOUDFLARE_WAF_PHASES.custom);
  if (!ruleset) {
    throw new Error('Cloudflare WAF custom phase ruleset is missing');
  }
  const matches = ruleset.rules.filter((rule) => rule.ref === ref);
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one ${input.environment} Cloudflare emergency rule`,
    );
  }
  const state = matches[0]!;
  if (!state.id) {
    throw new Error('Cloudflare emergency WAF rule is missing its ID');
  }
  const current = decodeManagedCloudflareWafRule(
    CLOUDFLARE_WAF_PHASES.custom,
    state,
    ref,
  );
  const desired = desiredCloudflareWafEmergencyRule(
    input.environment,
    input.active,
  );
  if (
    cloudflareWafRuleFingerprint(current)
    !== cloudflareWafRuleFingerprint({ ...desired, enabled: current.enabled })
  ) {
    throw new Error('Emergency Cloudflare WAF rule structure has drifted');
  }
  dependencies.log(
    `Workshop artifact ${input.environment} emergency stop: `
      + `${current.enabled ? 'active' : 'inactive'} -> `
      + `${input.active ? 'active' : 'inactive'} (${ref})`,
  );
  const summary = { ref, previousActive: current.enabled, requestedActive: input.active, changed: false };
  if (!input.apply) {
    dependencies.log(
      'Dry run only. --apply requires separate remote-write authorization.',
    );
    return summary;
  }
  if (current.enabled === input.active) {
    dependencies.log('Emergency rule already has the requested state.');
    return summary;
  }

  await dependencies.updateRule(ruleset.id, state.id, desired);
  const readback = await dependencies.readPhase(CLOUDFLARE_WAF_PHASES.custom);
  if (!readback) {
    throw new Error(
      'Cloudflare WAF custom phase readback is missing after emergency update',
    );
  }
  assertOnlyCloudflareEmergencyChanged(ruleset, readback, ref, desired);
  dependencies.log('Emergency Cloudflare WAF state was applied and verified.');
  return { ...summary, changed: true };
}

type ArtifactEmergencyRunInput = Readonly<{
  environment: ArtifactEnvironment;
  active: boolean;
  exactRuleId: string | undefined;
  zoneId: string | undefined;
  apply: boolean;
}>;

type ArtifactEmergencyProviderHandlers = Readonly<
  Record<
    PlatformProvider,
    (input: ArtifactEmergencyRunInput) => Promise<void>
  >
>;

const defaultArtifactEmergencyProviderHandlers:
  ArtifactEmergencyProviderHandlers = Object.freeze({
  cloudflare: async (input) => {
    if (input.exactRuleId) {
      throw new Error(
        '--rule-id is only valid with DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel; '
          + 'Cloudflare resolves the emergency rule by its stable ref',
      );
    }
    if (!input.zoneId?.trim()) {
      throw new Error(
        'Cloudflare emergency update requires --zone-id or CLOUDFLARE_ZONE_ID',
      );
    }
    await setWorkshopArtifactCloudflareEmergency(
      {
        environment: input.environment,
        active: input.active,
        apply: input.apply,
      },
      createCloudflareWafSyncDependencies(
        input.zoneId.trim(),
        WORKSHOP_PACKAGE_FILTER,
      ),
    );
  },
  vercel: async (input) => {
    if (input.zoneId) {
      throw new Error(
        '--zone-id is only valid with DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare',
      );
    }
    if (!input.exactRuleId) {
      throw new Error('Vercel emergency update requires --rule-id <exact-id>');
    }
    await setWorkshopArtifactEmergency({
      environment: input.environment,
      active: input.active,
      exactRuleId: input.exactRuleId,
      apply: input.apply,
    });
  },
});

export async function runWorkshopArtifactEmergency(
  input: ArtifactEmergencyRunInput,
  env: Readonly<Record<string, string | undefined>> = process.env,
  handlers: ArtifactEmergencyProviderHandlers =
    defaultArtifactEmergencyProviderHandlers,
): Promise<void> {
  const provider = resolvePlatformProvider(
    env,
    'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
  );
  await handlers[provider](input);
}

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index < 0 ? undefined : args[index + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const environment = valueAfter(args, '--environment');
  const exactRuleId = valueAfter(args, '--rule-id');
  const zoneIdArgument = valueAfter(args, '--zone-id');
  const zoneId = zoneIdArgument ?? process.env.CLOUDFLARE_ZONE_ID;
  const active = args.includes('--active');
  const inactive = args.includes('--inactive');
  const recognized = new Set([
    '--environment',
    environment,
    '--rule-id',
    exactRuleId,
    '--zone-id',
    zoneIdArgument,
    '--active',
    '--inactive',
    '--apply',
  ]);
  if (
    (environment !== 'preview' && environment !== 'production')
    || active === inactive
    || args.some((argument) => !recognized.has(argument))
  ) {
    throw new Error(
      'Usage: DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=<vercel|cloudflare> '
        + 'pnpm set:artifact:waf-emergency --environment <preview|production> '
        + '[--rule-id <exact-id>] <--active|--inactive> [--apply] '
        + '[--zone-id <zone-id>]',
    );
  }
  await runWorkshopArtifactEmergency({
    environment,
    active,
    exactRuleId,
    zoneId: zoneId?.trim() || undefined,
    apply: args.includes('--apply'),
  });
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
