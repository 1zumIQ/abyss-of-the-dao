import type { Target } from '@daoyuan/cli/target';

import type { ChildEnvelope } from './invoke';

/**
 * Acceptance suites: explicit, ordered compositions of existing commands
 * and focused tests. A suite owns no business behavior; each step is the
 * exact command an operator can run alone, and each produces its own check.
 * Suites are independent: completing one never starts another.
 */
export type SuiteInput = Readonly<{
  target: Target;
  candidate: string;
  apply: boolean;
  draft?: string;
  entryId?: string;
  fixture?: string;
  expectInstance?: string;
  installFixture?: string;
  /** Envelopes of steps that ran or passed earlier, by check name. */
  previous: Readonly<Record<string, Readonly<{ evidence: readonly string[] }>>>;
}>;

export type StepCommand =
  | Readonly<{ kind: 'daoyuan'; args: readonly string[] }>
  | Readonly<{ kind: 'test'; command: string; args: readonly string[]; environment: Readonly<Record<string, string>> }>;

export type SuiteStep = Readonly<{
  check: string;
  /** Prerequisites are cheap reads that also run in a plan; operations and tests run only with --apply. */
  role: 'prerequisite' | 'operation' | 'test';
  /** Holds the shared verification slot while it runs (exclusive build or browser test). */
  exclusive?: boolean;
  /** The command, or the suite inputs it still needs. */
  command(input: SuiteInput): StepCommand | Readonly<{ missing: readonly string[] }>;
  /** Further requirements on a passed envelope; returns the failure reason. */
  verify?(envelope: ChildEnvelope): string | null;
  /** Identity worth recording from a passed envelope. */
  identity?(envelope: ChildEnvelope): Readonly<{ key: string; value: unknown }> | null;
}>;

export type Suite = Readonly<{ name: string; summary: string; steps: readonly SuiteStep[] }>;

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' ? value as Record<string, unknown> : {});

export const SUITES: readonly Suite[] = [
  {
    name: 'creator-publication',
    summary: 'Character Creator save, validation, review, publication and signed .dymod readback on the target Workshop',
    steps: [
      {
        check: 'creator-publication/operator',
        role: 'prerequisite',
        command: ({ target }) => ({ kind: 'daoyuan', args: ['auth', 'whoami', '--target', target] }),
        verify: (envelope) => (
          Array.isArray(record(envelope.data).permissions) && (record(envelope.data).permissions as unknown[]).includes('workshop.actor')
            ? null
            : 'The operator token does not grant workshop.actor'
        ),
      },
      {
        check: 'creator-publication/deployment',
        role: 'prerequisite',
        command: ({ target, candidate }) => ({
          kind: 'daoyuan',
          args: ['deploy', 'wait', '--target', target, '--worker', 'workshop', '--commit', candidate, '--timeout', '0'],
        }),
        identity: (envelope) => ({ key: 'workshop-deployment', value: record(envelope.data).lastObservation ?? null }),
      },
      {
        check: 'creator-publication/build',
        role: 'operation',
        command: ({ target }) => ({ kind: 'daoyuan', args: ['creator', 'build', '--target', target] }),
      },
      {
        check: 'creator-publication/release',
        role: 'operation',
        command: ({ target, draft, entryId, apply, previous }) => {
          const artifact = previous['creator-publication/build']?.evidence[0];
          const missing = [...(draft ? [] : ['--draft']), ...(entryId ? [] : ['--entry-id'])];
          if (missing.length) return { missing };
          if (!artifact) return { missing: ['creator-publication/build artifact'] };
          return {
            kind: 'daoyuan',
            args: ['creator', 'release', '--target', target, '--draft', draft!, '--entry-id', entryId!, '--artifact', artifact, ...(apply ? ['--apply'] : [])],
          };
        },
      },
    ],
  },
  {
    name: 'tavern-native',
    summary: 'Native Tavern install, reload, stale-CAS rejection and restore against one isolated fixture',
    steps: [
      {
        check: 'tavern-native/fixture',
        role: 'prerequisite',
        command: ({ fixture, expectInstance }) => {
          const missing = [...(fixture ? [] : ['--fixture']), ...(expectInstance ? [] : ['--expect-instance'])];
          return missing.length
            ? { missing }
            : { kind: 'daoyuan', args: ['tavern', 'fixture', 'status', '--fixture', fixture!, '--expect-instance', expectInstance!] };
        },
        identity: (envelope) => {
          const fixture = record(record(envelope.data).fixture);
          return { key: 'tavern-fixture', value: { instanceId: fixture.instanceId, url: fixture.url, pinned: fixture.pinned, dataRoot: fixture.dataRoot } };
        },
      },
      {
        check: 'tavern-native/install-restore',
        role: 'test',
        exclusive: true,
        command: ({ fixture, installFixture }) => {
          const missing = [...(fixture ? [] : ['--fixture']), ...(installFixture ? [] : ['--install-fixture'])];
          return missing.length
            ? { missing }
            : {
              kind: 'test',
              command: 'pnpm',
              args: ['--filter', '@daoyuan/tavern-runtime', 'test:e2e:install', '--max-failures=1'],
              environment: { OPENING_TAVERN_FIXTURE: fixture!, CREATOR_INSTALL_FIXTURE: installFixture! },
            };
        },
      },
    ],
  },
];

export const SUITE_NAMES = SUITES.map((suite) => suite.name);

export function suiteNamed(name: string): Suite | undefined {
  return SUITES.find((suite) => suite.name === name);
}

/** The checks a set of suites plans, with the command each runs where it needs no further input. */
export function plannedChecks(suites: readonly string[], target: Target, candidate: string): readonly Readonly<{ name: string; suite: string; command?: string }>[] {
  return suites.flatMap((name) => (suiteNamed(name)?.steps ?? []).map((step) => {
    const command = step.command({ target, candidate, apply: false, previous: {} });
    return {
      name: step.check,
      suite: name,
      ...('kind' in command ? { command: describeCommand(command) } : {}),
    };
  }));
}

export function describeCommand(command: StepCommand): string {
  const quote = (arg: string) => (/^[\w./:=@,+<>-]+$/u.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);
  if (command.kind === 'daoyuan') return ['daoyuan', ...command.args].map(quote).join(' ');
  const environment = Object.entries(command.environment).map(([key, value]) => `${key}=${quote(value)}`);
  return [...environment, command.command, ...command.args].map((part) => (part.includes('=') ? part : quote(part))).join(' ');
}
