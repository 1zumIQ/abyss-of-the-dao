import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../kernel/operation';
import { acceptanceStartContract } from './contract';
import { updateAcceptance } from './store';
import { plannedChecks, SUITE_NAMES } from './suites';
import { step } from '../../kernel/step';

/**
 * Creates the record, or reopens it for the same candidate and target. A
 * different candidate is drift: start a new acceptance instead of adopting it.
 */
export default defineOperation(acceptanceStartContract, Effect.fn('ops-cli.acceptance.start')(function* (input, context) {
  const unknown = (input.suite ?? []).filter((suite) => !SUITE_NAMES.includes(suite));
  if (unknown.length) return yield* Effect.fail(failed(`Unknown suite ${unknown.join(', ')}; known suites: ${SUITE_NAMES.join(', ')}`));
  const now = new Date().toISOString();
  let reopened = false;
  const record = yield* step(context, 'write-record', updateAcceptance(context.repositoryRoot, context.environment, input.acceptance, (current) => {
    if (current && !current.candidate.commit.toLowerCase().startsWith(input.candidate.toLowerCase())
      && !input.candidate.toLowerCase().startsWith(current.candidate.commit.toLowerCase())) {
      throw failed(`Acceptance ${input.acceptance} is for candidate ${current.candidate.commit}, not ${input.candidate}; start a new acceptance`);
    }
    if (current && current.target !== input.target) {
      throw failed(`Acceptance ${input.acceptance} targets ${current.target}, not ${input.target}`);
    }
    reopened = current !== null;
    const base = current ?? {
      version: 1 as const, id: input.acceptance, createdAt: now, updatedAt: now,
      candidate: { commit: input.candidate }, target: input.target, suites: [], identities: {}, drift: [], checks: {}, resources: [],
    };
    const suites = [...new Set([...base.suites, ...(input.suite ?? [])])];
    const checks = { ...base.checks };
    for (const planned of [...plannedChecks(suites, input.target, base.candidate.commit), ...(input.check ?? []).map((name) => ({ name }))]) {
      const existing = checks[planned.name];
      checks[planned.name] = existing
        ? { ...existing, planned: true }
        : { ...('suite' in planned ? { suite: planned.suite } : {}), ...('command' in planned ? { command: planned.command } : {}), planned: true, attempts: [] };
    }
    return { ...base, suites, checks };
  }));
  return {
    status: 'passed',
    data: { acceptance: record.id, reopened, candidate: record.candidate, target: record.target, suites: record.suites, checks: Object.keys(record.checks) },
  };
}));
