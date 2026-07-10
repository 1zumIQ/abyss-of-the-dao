import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import {
  firewallPreservationFingerprint,
  planApplauseFirewallRules,
  type FirewallRule,
} from './applause-firewall-config';

type FirewallConfig = {
  firewallEnabled?: boolean;
  crs?: unknown;
  managedRules?: unknown;
  ips?: unknown;
  rules: FirewallRule[];
};

type FirewallOverview = {
  active: FirewallConfig;
  draft: unknown;
};

function vercelJson<T>(args: string[]): T {
  const output = execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(output) as T;
}

function vercel(args: string[]): void {
  execFileSync('pnpm', ['exec', 'vercel', ...args], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}

function readOverview(): FirewallOverview {
  const overview = vercelJson<FirewallOverview>(['firewall', 'overview', '--json']);
  if (!overview.active || !Array.isArray(overview.active.rules)) {
    throw new Error('Vercel returned an invalid Firewall overview');
  }
  return overview;
}

function assertPreserved(before: FirewallConfig, after: FirewallConfig): void {
  if (firewallPreservationFingerprint(before) !== firewallPreservationFingerprint(after)) {
    throw new Error('A pre-existing Firewall setting or rule changed unexpectedly');
  }
  const existingIds = before.rules.map((rule) => rule.id).filter(Boolean);
  const afterIds = after.rules.map((rule) => rule.id);
  for (let index = 0; index < existingIds.length; index += 1) {
    if (afterIds[index] !== existingIds[index]) {
      throw new Error('A pre-existing Firewall rule changed priority unexpectedly');
    }
  }
}

export function syncApplauseFirewall(apply: boolean): void {
  const beforeOverview = readOverview();
  if (beforeOverview.draft !== null) {
    throw new Error('Firewall has unrelated unpublished draft changes; publish or discard them first');
  }

  const before = beforeOverview.active;
  const plan = planApplauseFirewallRules(before.rules);
  console.log(`Applause Firewall: ${plan.reuse.length} reusable, ${plan.add.length} to add`);
  for (const rule of plan.add) console.log(`  + ${rule.name}`);
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to stage, verify, and publish atomically.');
    return;
  }
  if (plan.add.length === 0) {
    console.log('Firewall already matches the repository contract.');
    return;
  }

  let stagingStarted = false;
  let published = false;
  try {
    for (const rule of plan.add) {
      stagingStarted = true;
      vercel(['firewall', 'rules', 'add', '--json', JSON.stringify(rule), '--yes']);
    }

    const draftRules = vercelJson<{ rules: FirewallRule[]; hasDraft: boolean }>([
      'firewall', 'rules', 'list', '--expand', '--json',
    ]);
    if (!draftRules.hasDraft) throw new Error('Firewall additions were not staged as a draft');
    const draftPlan = planApplauseFirewallRules(draftRules.rules);
    if (draftPlan.add.length !== 0) throw new Error('Firewall draft is missing required rules');
    assertPreserved(before, { ...before, rules: draftRules.rules });

    vercel(['firewall', 'publish', '--yes']);
    published = true;
  } catch (error) {
    if (!published && stagingStarted) {
      try {
        const current = readOverview();
        const activePlan = planApplauseFirewallRules(current.active.rules);
        if (activePlan.add.length === 0) {
          assertPreserved(before, current.active);
          published = true;
        } else if (current.draft !== null) {
          vercel(['firewall', 'discard', '--yes']);
        }
      } catch {
        // Preserve the original failure. The next dry run will expose any remaining draft.
      }
    }
    if (!published) throw error;
  }

  const after = readOverview();
  if (after.draft !== null) throw new Error('Firewall still has unpublished changes after publish');
  const finalPlan = planApplauseFirewallRules(after.active.rules);
  if (finalPlan.add.length !== 0) throw new Error('Published Firewall is missing required rules');
  assertPreserved(before, after.active);
  console.log('Published and verified all five applause Firewall rules.');
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--apply')) {
    throw new Error('Usage: pnpm sync:applause:waf [--apply]');
  }
  syncApplauseFirewall(args.includes('--apply'));
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main();
