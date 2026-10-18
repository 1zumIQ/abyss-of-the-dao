import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  decodeFirewallOverview,
  type FirewallOverview,
} from './sync-artifact-firewall';

type ArtifactEnvironment = keyof typeof WORKSHOP_ARTIFACT_EMERGENCY_RULE_NAME;

export type ArtifactEmergencyDependencies = Readonly<{
  readOverview(): FirewallOverview;
  editRule(id: string, rule: FirewallRule): void;
  publish(): void;
  log(message: string): void;
}>;

function readVercelOverview(): FirewallOverview {
  const output = execFileSync(
    'pnpm',
    ['exec', 'vercel', 'firewall', 'overview', '--json'],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  return decodeFirewallOverview(JSON.parse(output) as unknown);
}

function vercel(args: readonly string[]): void {
  execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}

const defaultDependencies: ArtifactEmergencyDependencies = {
  readOverview: readVercelOverview,
  editRule: (id, rule) => vercel([
    'firewall',
    'rules',
    'edit',
    id,
    '--json',
    JSON.stringify(rule),
    '--yes',
  ]),
  publish: () => vercel(['firewall', 'publish', '--yes']),
  log: (message) => console.log(message),
};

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

export function setWorkshopArtifactEmergency(
  input: Readonly<{
    environment: ArtifactEnvironment;
    active: boolean;
    exactRuleId: string;
    apply: boolean;
  }>,
  dependencies: ArtifactEmergencyDependencies = defaultDependencies,
): void {
  const initial = dependencies.readOverview();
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

  dependencies.editRule(input.exactRuleId, desired);
  const staged = dependencies.readOverview();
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
  dependencies.publish();

  const readback = dependencies.readOverview();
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

function valueAfter(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index < 0 ? undefined : args[index + 1];
}

function main(): void {
  const args = process.argv.slice(2);
  const environment = valueAfter(args, '--environment');
  const exactRuleId = valueAfter(args, '--rule-id');
  const active = args.includes('--active');
  const inactive = args.includes('--inactive');
  const recognized = new Set([
    '--environment',
    environment,
    '--rule-id',
    exactRuleId,
    '--active',
    '--inactive',
    '--apply',
  ]);
  if (
    (environment !== 'preview' && environment !== 'production')
    || !exactRuleId
    || active === inactive
    || args.some((argument) => !recognized.has(argument))
  ) {
    throw new Error(
      'Usage: pnpm set:artifact:waf-emergency --environment '
        + '<preview|production> --rule-id <exact-id> '
        + '<--active|--inactive> [--apply]',
    );
  }
  setWorkshopArtifactEmergency({
    environment,
    exactRuleId,
    active,
    apply: args.includes('--apply'),
  });
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main();
