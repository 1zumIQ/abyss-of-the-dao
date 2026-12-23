import { relative } from 'node:path';
import * as Effect from 'effect/Effect';

import type { OperationStatus } from '@daoyuan/cli/operation';

import { readRunRecords } from '../../kernel/run-directory';
import { effectiveRunState, runOutcomeSchema, type RunState } from '../../kernel/run-outcome';
import type { AcceptanceRecord, CheckStatus, ResourceRecord } from './store';
import { CHECK_STATUSES, resourceKey } from './store';

/**
 * Acceptance reports, rendered only from persisted records: the acceptance
 * record and the `outcome.json` of each CLI run it references. Rendering
 * reads local files and never runs a test, a command or a provider call,
 * so a report can be regenerated at any time. Raw logs and artifacts stay
 * linked evidence.
 */
export type RunSummary = Readonly<{
  runId: string;
  state: RunState | 'missing';
  status?: OperationStatus;
  failedStep?: string;
  reason?: string;
  debugCommand?: string;
  currentStep?: string;
  durationMs?: number;
  outcomePath?: string;
  logPath?: string;
}>;

export type ReportedCheck = Readonly<{
  name: string;
  suite?: string;
  command?: string;
  status: CheckStatus;
  attempts: number;
  recordedAt?: string;
  detail?: string;
  evidence: readonly string[];
  run?: RunSummary;
  reused?: Readonly<{ source: string; identity: string }>;
  /** An earlier attempt failed or was blocked and the latest passed. */
  resolvedBlocker: boolean;
}>;

export type AcceptanceOutcome = 'passed' | 'failed' | 'blocked' | 'interrupted' | 'incomplete';

export type AcceptanceReport = Readonly<{
  acceptance: string;
  basedOn: string;
  candidate: AcceptanceRecord['candidate'];
  target: AcceptanceRecord['target'];
  suites: readonly string[];
  outcome: AcceptanceOutcome;
  counts: Readonly<Record<CheckStatus, number>>;
  checks: readonly ReportedCheck[];
  currentBlocker: ReportedCheck | null;
  remaining: readonly string[];
  nextCommand: string | null;
  resolvedBlockers: readonly string[];
  identities: AcceptanceRecord['identities'];
  drift: AcceptanceRecord['drift'];
  resources: readonly (ResourceRecord & Readonly<{ key: string; owned: boolean; state: string }>)[];
  durations: Readonly<{ checksMs: number }>;
}>;

type Environment = Readonly<Record<string, string | undefined>>;

export const summarizeRun = Effect.fn('ops-cli.acceptance.summarize-run')(function* (repositoryRoot: string, environment: Environment, runId: string): Effect.fn.Return<RunSummary, unknown> {
  // A run directory that does not exist reads as null; an invalid ID or unreadable record is a failure to print.
  const records = yield* readRunRecords(repositoryRoot, environment, runId);
  if (!records) return { runId, state: 'missing' };
  const parsed = runOutcomeSchema.safeParse(records.outcome);
  if (!parsed.success) return { runId, state: 'missing', logPath: relative(repositoryRoot, `${records.path}/output.log`) };
  const outcome = parsed.data;
  const envelope = outcome.envelope;
  return {
    runId,
    state: effectiveRunState(outcome),
    ...(envelope ? { status: envelope.status } : {}),
    ...(envelope?.failedStep ? { failedStep: envelope.failedStep } : {}),
    ...(envelope?.reason ? { reason: envelope.reason } : {}),
    ...(envelope?.debugCommand ? { debugCommand: envelope.debugCommand } : {}),
    ...(outcome.currentStep ? { currentStep: outcome.currentStep } : {}),
    ...(envelope?.durationMs === undefined ? {} : { durationMs: envelope.durationMs }),
    outcomePath: relative(repositoryRoot, `${records.path}/outcome.json`),
    logPath: relative(repositoryRoot, `${records.path}/output.log`),
  };
});

/** The check status each operation status implies. */
export const CHECK_STATUS_OF: Readonly<Record<OperationStatus, CheckStatus>> = {
  passed: 'passed', failed: 'failed', blocked: 'blocked', manual_required: 'blocked',
};

/** The status a finished or abandoned run implies for the check that references it. */
export function checkStatusOfRun(run: RunSummary): CheckStatus {
  if (run.state === 'missing') return 'not_run';
  if (run.state !== 'finished') return 'failed';
  // A finished run without an envelope proved nothing.
  return run.status === undefined ? 'blocked' : CHECK_STATUS_OF[run.status];
}

export function resourceState(resource: ResourceRecord): string {
  if (resource.disposition !== 'disposable') return resource.disposition;
  return resource.cleanup?.status === 'cleaned' || resource.cleanup?.status === 'gone' ? 'cleaned' : resource.cleanup?.status === 'failed' ? 'cleanup-failed' : 'pending-cleanup';
}

export const buildReport = Effect.fn('ops-cli.acceptance.build-report')(function* (record: AcceptanceRecord, repositoryRoot: string, environment: Environment): Effect.fn.Return<AcceptanceReport, unknown> {
  const checks: ReportedCheck[] = [];
  for (const [name, check] of Object.entries(record.checks)) {
    const latest = check.attempts.at(-1);
    const run = latest?.runId ? (yield* summarizeRun(repositoryRoot, environment, latest.runId)) : undefined;
    const earlierProblem = check.attempts.slice(0, -1).some((attempt) => attempt.pending || attempt.status === 'failed' || attempt.status === 'blocked');
    const status: CheckStatus = latest?.pending && run && run.state !== 'running'
      ? checkStatusOfRun(run)
      : latest?.status ?? 'not_run';
    checks.push({
      name,
      ...(check.suite ? { suite: check.suite } : {}),
      ...(check.command ? { command: check.command } : {}),
      status,
      attempts: check.attempts.length,
      ...(latest ? { recordedAt: latest.recordedAt, evidence: latest.evidence } : { evidence: [] }),
      ...(latest?.detail ? { detail: latest.detail } : {}),
      ...(run ? { run } : {}),
      ...(latest?.reused ? { reused: latest.reused } : {}),
      resolvedBlocker: status === 'passed' && earlierProblem,
    } as ReportedCheck);
  }
  const counts = Object.fromEntries(CHECK_STATUSES.map((status) => [status, checks.filter((check) => check.status === status).length])) as Record<CheckStatus, number>;
  const blocker = checks.find((check) => check.status === 'failed' || check.status === 'blocked') ?? null;
  const remaining = checks.filter((check) => check.status === 'not_run').map((check) => check.name);
  const interrupted = blocker?.run && blocker.run.state === 'interrupted';
  const outcome: AcceptanceOutcome = blocker
    ? (interrupted ? 'interrupted' : blocker.status === 'blocked' ? 'blocked' : 'failed')
    : remaining.length > 0 || checks.length === 0 ? 'incomplete' : 'passed';
  const nextCommand = blocker
    ? blocker.run?.debugCommand ?? blocker.command ?? null
    : checks.find((check) => check.status === 'not_run')?.command ?? null;
  return {
    acceptance: record.id,
    basedOn: record.updatedAt,
    candidate: record.candidate,
    target: record.target,
    suites: record.suites,
    outcome,
    counts,
    checks,
    currentBlocker: blocker,
    remaining,
    nextCommand,
    resolvedBlockers: checks.filter((check) => check.resolvedBlocker).map((check) => check.name),
    identities: record.identities,
    drift: record.drift,
    resources: record.resources.map((resource) => ({
      ...resource,
      key: resourceKey(resource),
      owned: resource.disposition !== 'shared',
      state: resourceState(resource),
    })),
    durations: { checksMs: checks.reduce((total, check) => total + (check.run?.durationMs ?? 0), 0) },
  };
});

const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

export function renderMarkdown(report: AcceptanceReport): string {
  const lines = [
    `# Acceptance ${report.acceptance}`,
    '',
    `- Candidate: \`${report.candidate.commit}\``,
    `- Target: ${report.target}`,
    `- Suites: ${report.suites.length ? report.suites.join(', ') : 'none'}`,
    `- Outcome: **${report.outcome}**`,
    `- Record as of: ${report.basedOn}`,
    `- Checks: ${CHECK_STATUSES.map((status) => `${report.counts[status]} ${status.replace('_', '-')}`).join(', ')}`,
    '',
  ];
  if (report.currentBlocker) {
    lines.push('## Current blocker', '', `\`${report.currentBlocker.name}\` is ${report.currentBlocker.status}`
      + `${report.currentBlocker.run?.reason ? `: ${cell(report.currentBlocker.run.reason)}` : report.currentBlocker.detail ? `: ${cell(report.currentBlocker.detail)}` : ''}.`, '');
  }
  if (report.nextCommand) lines.push(`Next command: \`${report.nextCommand}\``, '');
  if (report.resolvedBlockers.length) lines.push(`Resolved blockers: ${report.resolvedBlockers.map((name) => `\`${name}\``).join(', ')}`, '');
  lines.push('## Checks', '', '| Check | Status | Run | Evidence | Detail |', '| --- | --- | --- | --- | --- |');
  for (const check of report.checks) {
    const run = check.run ? `${check.run.runId} (${check.run.state}${check.run.status ? `, ${check.run.status}` : ''})` : check.reused ? `reused: ${check.reused.source}` : '';
    const detail = check.run?.reason ?? check.detail ?? (check.reused ? `identity ${check.reused.identity}` : '');
    lines.push(`| ${cell(check.name)} | ${check.status} | ${cell(run)} | ${cell(check.evidence.join(', '))} | ${cell(detail)} |`);
  }
  if (report.drift.length) {
    lines.push('', '## Candidate drift', '', ...report.drift.map((entry) => `- ${entry.at}: ${entry.detail}`));
  }
  if (report.resources.length) {
    lines.push('', '## Resources', '', '| Resource | Target | Disposition | State | Note |', '| --- | --- | --- | --- | --- |');
    for (const resource of report.resources) {
      lines.push(`| ${cell(resource.key)} | ${resource.target} | ${resource.disposition} | ${resource.state} | ${cell(resource.cleanup?.detail ?? resource.note ?? '')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}
