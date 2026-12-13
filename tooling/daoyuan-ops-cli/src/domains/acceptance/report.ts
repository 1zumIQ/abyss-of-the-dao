import { join, relative } from 'node:path';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { writeJsonAtomically } from '../../kernel/run-directory';
import { defineOperation } from '../../kernel/operation';
import { acceptanceReportContract } from './contract';
import { buildReport, renderMarkdown } from './render';
import { acceptanceDirectory, readAcceptance } from './store';
import { step } from '../../kernel/step';

/** Read-only over remote systems: it renders persisted records and makes no test, command or provider call. */
export default defineOperation(acceptanceReportContract, Effect.fn('ops-cli.acceptance.report')(function* (input, context) {
  const record = yield* step(context, 'read-record', readAcceptance(context.repositoryRoot, context.environment, input.acceptance));
  const report = yield* step(context, 'build-report', buildReport(record, context.repositoryRoot, context.environment));
  const directory = acceptanceDirectory(context.repositoryRoot, context.environment, input.acceptance);
  yield* step(context, 'write-report', Effect.gen(function* () {
    yield* writeJsonAtomically(join(directory, 'report.json'), report);
    const { writeFile, rename } = yield* awaitPort(import('node:fs/promises'));
    const temporary = join(directory, `report.md.${process.pid}.tmp`);
    yield* awaitPort(writeFile(temporary, renderMarkdown(report), { mode: 0o600 }));
    yield* awaitPort(rename(temporary, join(directory, 'report.md')));
  }));
  return {
    status: 'passed',
    artifactPath: relative(context.repositoryRoot, join(directory, 'report.md')),
    data: {
      acceptance: report.acceptance,
      outcome: report.outcome,
      counts: report.counts,
      currentBlocker: report.currentBlocker && { name: report.currentBlocker.name, status: report.currentBlocker.status, reason: report.currentBlocker.run?.reason ?? report.currentBlocker.detail },
      remaining: report.remaining,
      nextCommand: report.nextCommand,
      resolvedBlockers: report.resolvedBlockers,
      resources: report.resources.map((resource) => ({ key: resource.key, disposition: resource.disposition, state: resource.state })),
      report: relative(context.repositoryRoot, join(directory, 'report.json')),
    },
  };
}));
