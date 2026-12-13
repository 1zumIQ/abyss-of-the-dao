import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { relative } from 'node:path';
import { finished } from 'node:stream/promises';

import { blocked, failed, type OperationContext } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { runDaoyuan, type ChildEnvelope } from '../acceptance/invoke';
import { checkStatusOfRun, summarizeRun } from '../acceptance/render';
import { readAcceptance, updateAcceptance, withAttempt, type AcceptanceRecord, type CheckStatus } from '../acceptance/store';
import { describeCommand, suiteNamed, type StepCommand, type SuiteInput, type SuiteStep } from '../acceptance/suites';
import { verifySuiteContract } from './contract';
import { step as recordStep } from '../../kernel/step';

/**
 * One acceptance suite over its existing commands and tests. Every step is
 * its own check in the acceptance record: a plan runs only the cheap
 * read-only prerequisites and lists the rest; `--apply` runs what remains.
 * A check that already passed for this candidate is reported, not rerun,
 * and an interrupted one is resumed by its own command, which reads the
 * authoritative remote state first (a Creator release resumes from its
 * draft's stage, so a restart never submits or publishes twice).
 */
type StepReport = Readonly<{
  check: string;
  role: SuiteStep['role'];
  command?: string;
  state: 'completed' | 'ran' | 'planned' | 'not-run' | 'missing-input';
  status?: CheckStatus;
  runId?: string;
  reason?: string;
  debugCommand?: string;
  missing?: readonly string[];
  resumedFrom?: string;
}>;

const ENVELOPE_CHECK: Readonly<Record<ChildEnvelope['status'], CheckStatus>> = {
  passed: 'passed', failed: 'failed', blocked: 'blocked', manual_required: 'blocked',
};

/** Runs a focused test command, through the shared verification slot when one is configured. */
const runTest = Effect.fn('ops-cli.verify.run-test')(function* (command: Extract<StepCommand, { kind: 'test' }>, check: string, acceptance: string, context: OperationContext) {
  const logName = `${check.replaceAll('/', '-')}.log`;
  const log = createWriteStream(context.artifacts.path(logName), { flags: 'a', mode: 0o600 });
  const slot = context.environment.DAOYUAN_SLOT;
  const [file, args] = slot
    ? [slot, ['run', `acceptance-${acceptance}`, '--', command.command, ...command.args]]
    : [command.command, [...command.args]];
  const started = Date.now();
  const code = yield* Effect.callback<number | null, unknown>((resume) => {
    const child = spawn(file, args, {
      cwd: context.repositoryRoot,
      env: { ...(context.environment as NodeJS.ProcessEnv), ...command.environment },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    const abort = () => child.kill('SIGINT');
    context.signal.addEventListener('abort', abort, { once: true });
    child.once('error', (error) => { resume(Effect.fail(error)); });
    child.once('close', (exit) => {
      context.signal.removeEventListener('abort', abort);
      resume(Effect.succeed(exit));
    });
    // An interrupted check stops its command as the operation's deadline does.
    return Effect.sync(abort);
  });
  log.end();
  // The log is the check's evidence; a log that could not be written fails the step instead of pointing at a broken file.
  yield* portStep(() => finished(log));
  return { code, durationMs: Date.now() - started, log: relative(context.repositoryRoot, context.artifacts.path(logName)) };
});

export default defineOperation(verifySuiteContract, Effect.fn('ops-cli.verify.suite')(function* (input, context) {
  const suite = suiteNamed(input.suite)!;
  let record: AcceptanceRecord = yield* recordStep(context, 'read-acceptance', Effect.gen(function* () {
    const current = yield* readAcceptance(context.repositoryRoot, context.environment, input.acceptance);
    if (current.target !== input.target) return yield* Effect.fail(failed(`Acceptance ${current.id} targets ${current.target}, not ${input.target}`));
    const same = current.candidate.commit.toLowerCase().startsWith(input.candidate.toLowerCase())
      || input.candidate.toLowerCase().startsWith(current.candidate.commit.toLowerCase());
    if (!same) return yield* Effect.fail(failed(`Acceptance ${current.id} is for candidate ${current.candidate.commit}, not ${input.candidate}; start a new acceptance for a moved candidate`));
    if (!current.suites.includes(suite.name)) {
      return yield* Effect.fail(failed(`Acceptance ${current.id} does not select ${suite.name}; add it with daoyuan acceptance start --suite ${suite.name}`));
    }
    return current;
  }));
  const candidate = record.candidate.commit;
  const rerun = new Set(input.rerun ?? []);
  const unknownRerun = [...rerun].filter((check) => !suite.steps.some((step) => step.check === check));
  if (unknownRerun.length) return yield* Effect.fail(failed(`${suite.name} has no check ${unknownRerun.join(', ')}`));

  const previous: Record<string, { evidence: readonly string[] }> = {};
  const continuing = input.apply && suite.steps.some((step) => step.role !== 'prerequisite'
    && (record.checks[step.check]?.attempts.at(-1)?.status !== 'passed' || rerun.has(step.check)));
  for (const step of suite.steps) {
    const latest = record.checks[step.check]?.attempts.at(-1);
    if (latest?.status === 'passed') previous[step.check] = { evidence: latest.evidence };
  }
  const suiteInput = (): SuiteInput => ({
    target: input.target, candidate, apply: input.apply, previous,
    ...(input.draft ? { draft: input.draft } : {}),
    ...(input.entryId ? { entryId: input.entryId } : {}),
    ...(input.fixture ? { fixture: input.fixture } : {}),
    ...(input.expectInstance ? { expectInstance: input.expectInstance } : {}),
    ...(input.installFixture ? { installFixture: input.installFixture } : {}),
  });

  // Inputs every step will need, reported before anything runs.
  const missing = [...new Set(suite.steps.flatMap((step) => {
    const done = previous[step.check] && !rerun.has(step.check);
    const command = step.command(suiteInput());
    return done || 'kind' in command ? [] : command.missing.filter((name) => name.startsWith('--'));
  }))];
  if (missing.length) {
    return yield* Effect.fail(blocked(`${suite.name} needs ${missing.join(', ')}`, { missing, debug: { operation: 'verify.suite', input: {} } }));
  }

  const report: StepReport[] = [];
  let stopped: string | undefined;
  for (const step of suite.steps) {
    const latest = record.checks[step.check]?.attempts.at(-1);
    const command = step.command(suiteInput());
    const rendered = 'kind' in command ? describeCommand(command) : undefined;
    if (stopped) {
      report.push({ check: step.check, role: step.role, ...(rendered ? { command: rendered } : {}), state: 'not-run', reason: `Not run after ${stopped}` });
      continue;
    }
    const observeDeployment = continuing && step.check.endsWith('/deployment');
    if (latest?.status === 'passed' && !rerun.has(step.check) && !observeDeployment) {
      context.steps.skip(step.check, `Completed${latest.runId ? ` in run ${latest.runId}` : ''} for ${candidate}`);
      report.push({ check: step.check, role: step.role, ...(rendered ? { command: rendered } : {}), state: 'completed', status: 'passed', ...(latest.runId ? { runId: latest.runId } : {}) });
      continue;
    }
    if (!('kind' in command) && !input.apply && command.missing.every((name) => !name.startsWith('--'))) {
      // It consumes an earlier planned step's output.
      context.steps.skip(step.check, `Planned after ${command.missing.join(', ')}`);
      report.push({ check: step.check, role: step.role, state: 'planned', reason: `Needs ${command.missing.join(', ')}` });
      continue;
    }
    if (!('kind' in command)) {
      report.push({ check: step.check, role: step.role, state: 'missing-input', missing: command.missing });
      stopped = step.check;
      continue;
    }
    if (!input.apply && step.role !== 'prerequisite') {
      context.steps.skip(step.check, `Planned: ${rendered}`);
      report.push({ check: step.check, role: step.role, command: rendered!, state: 'planned' });
      continue;
    }
    const resumed = latest?.runId ? (yield* summarizeRun(context.repositoryRoot, context.environment, latest.runId)) : undefined;
    const resumedFrom = resumed && resumed.state === 'interrupted' ? resumed.runId : undefined;

    let status: CheckStatus | undefined;
    let runId: string | undefined;
    let reason: string | undefined;
    let debugCommand: string | undefined;
    const evidence: string[] = [];
    yield* recordStep(context, step.check, Effect.gen(function* () {
      // Link the in-flight check before starting work, even if the child never returns an envelope.
      record = yield* updateAcceptance(context.repositoryRoot, context.environment, record.id, (current) => withAttempt(current!, step.check, {
        status: 'not_run',
        recordedAt: new Date().toISOString(),
        runId: context.runId,
        pending: true,
        evidence: [],
      }, { suite: suite.name, command: rendered! }));
      const attemptIndex = record.checks[step.check]!.attempts.length - 1;
      if (command.kind === 'daoyuan') {
        const envelope = yield* runDaoyuan(context, command.args);
        runId = envelope.runId;
        status = ENVELOPE_CHECK[envelope.status];
        reason = envelope.reason;
        debugCommand = envelope.debugCommand;
        if (envelope.artifactPath) evidence.push(envelope.artifactPath);
        if (envelope.outcomePath) evidence.push(envelope.outcomePath);
        if (status === 'passed') {
          const problem = step.verify?.(envelope);
          if (problem) {
            status = 'failed';
            reason = problem;
          }
        }
        const identity = status === 'passed' ? step.identity?.(envelope) : null;
        const data = envelope.data as { match?: { otherCommits?: readonly string[] } } | undefined;
        const drift = step.check.endsWith('/deployment') && status !== 'passed' && data?.match?.otherCommits?.length
          ? `${data.match.otherCommits.join(', ')} active instead of ${candidate}`
          : null;
        record = yield* updateAcceptance(context.repositoryRoot, context.environment, record.id, (current) => ({
          ...current!,
          ...(identity ? { identities: { ...current!.identities, [identity.key]: identity.value } } : {}),
          ...(drift ? { drift: [...current!.drift, { at: new Date().toISOString(), detail: drift }] } : {}),
        }));
      } else {
        const result = yield* runTest(command, step.check, record.id, context);
        evidence.push(result.log);
        status = result.code === 0 ? 'passed' : 'failed';
        if (status !== 'passed') reason = `${describeCommand(command)} exited with ${result.code ?? 'a signal'}; see ${result.log}`;
      }
      const recorded: CheckStatus = status ?? 'failed';
      record = yield* updateAcceptance(context.repositoryRoot, context.environment, record.id, (current) => {
        const check = current!.checks[step.check]!;
        return {
          ...current!,
          checks: {
            ...current!.checks,
            [step.check]: {
              ...check,
              attempts: check.attempts.map((attempt, index) => index === attemptIndex ? {
                status: recorded,
                recordedAt: new Date().toISOString(),
                ...(runId ? { runId } : {}),
                evidence,
                ...(reason ? { detail: reason } : {}),
              } : attempt),
            },
          },
        };
      });
      if (recorded !== 'passed') return yield* Effect.fail(failed(reason ?? `${step.check} ${recorded}`));
    })).pipe(Effect.catch((error) => Effect.sync(() => {
      // The step recorder logged this failure as the step's detail. A check
      // that passed before its result could be recorded has not passed.
      if (status === 'passed') {
        status = 'failed';
        reason = `${step.check} passed but its result could not be recorded: ${error instanceof Error ? error.message : String(error)}`;
      }
    })));
    // A step that threw before recording (the child could not start) reads its run, if any.
    status ??= runId ? checkStatusOfRun((yield* summarizeRun(context.repositoryRoot, context.environment, runId))) : 'failed';
    if (status === 'passed') previous[step.check] = { evidence };
    report.push({
      check: step.check, role: step.role, command: rendered!, state: 'ran', status,
      ...(runId ? { runId } : {}), ...(reason ? { reason } : {}), ...(debugCommand ? { debugCommand } : {}),
      ...(resumedFrom ? { resumedFrom } : {}),
    });
    if (status !== 'passed') stopped = step.check;
  }

  const failing = report.find((step) => step.state === 'ran' && step.status !== 'passed') ?? report.find((step) => step.state === 'missing-input');
  const planned = report.filter((step) => step.state === 'planned');
  const nextCommand = failing
    ? failing.debugCommand ?? failing.command ?? null
    : planned[0] ? `daoyuan verify suite --acceptance ${record.id} --suite ${suite.name} … --apply` : null;
  const data = {
    acceptance: record.id,
    suite: suite.name,
    candidate,
    target: input.target,
    applied: input.apply,
    steps: report,
    nextCommand,
    report: `daoyuan acceptance report --acceptance ${record.id}`,
  };
  if (!failing) return { status: 'passed', data };
  const status = failing.status === 'blocked' ? 'blocked' : 'failed';
  return {
    status,
    reason: `${failing.check}: ${failing.reason ?? failing.missing?.join(', ') ?? failing.status}`,
    data,
  };
}));
