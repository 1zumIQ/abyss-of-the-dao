import { relative } from 'node:path';

import { captureCommand, runCommand } from '@daoyuan/cli/command';
import type { OperationContext } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { versionBuildContract } from './contract';
import { step } from '../../kernel/step';

/** Generated catalog, search and term-index outputs the build writes. */
const GENERATED_OUTPUTS = ['packages/data/generated'] as const;

/** The changed and untracked files under `paths`. */
const changedFiles = Effect.fn('ops-cli.version.changed-files')(function* (context: OperationContext, paths: readonly string[]) {
  const status = yield* captureCommand('git', ['status', '--porcelain', '--untracked-files=all', '--', ...paths], {
    cwd: context.repositoryRoot,
    environment: context.environment as NodeJS.ProcessEnv,
    timeoutMs: 60_000,
    signal: context.signal,
  });
  return status.split('\n').filter(Boolean).map((line) => line.slice(3));
});

/**
 * The catalog `generatedAt` is the newest source commit time of its inputs,
 * so uncommitted inputs must be committed first (or the canonical
 * SOURCE_DATE_EPOCH supplied); wall-clock time is never used. The build is
 * its owners' entry, `build:data`: the version-artifact check, catalog,
 * search and term-index data, and the Wiki public copy.
 */
export default defineOperation(versionBuildContract, Effect.fn('ops-cli.version.build')(function* (input, context) {
  const inputs = context.subject.provision.timestampInputs().map((path) => relative(context.repositoryRoot, path));
  const uncommitted = yield* step(context, 'check-inputs', changedFiles(context, inputs));
  const epoch = context.environment.SOURCE_DATE_EPOCH;
  const data = { applied: false, inputs: inputs.length, uncommitted, sourceDateEpoch: epoch ?? null, ready: uncommitted.length === 0 || Boolean(epoch) };
  if (!data.ready) {
    const reason = `Commit the catalog inputs before the final generation (their source commit time is the build timestamp): ${uncommitted.join(', ')}`;
    if (!input.apply) {
      context.steps.skip('build-data', reason);
      return { status: 'passed', data: { ...data, next: 'Commit the listed inputs, then daoyuan version build --apply' } };
    }
    return { status: 'failed', reason, data };
  }
  if (!input.apply) {
    context.steps.skip('build-data', 'Plan only: rerun with --apply to build');
    return { status: 'passed', data };
  }
  yield* step(context, 'build-data', portStep(() => runCommand('pnpm', ['-s', 'build:data'], {
    cwd: context.repositoryRoot, environment: context.environment as NodeJS.ProcessEnv,
  })));
  const changed = yield* changedFiles(context, GENERATED_OUTPUTS);
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('changed-files.json', changed));
  return { status: 'passed', artifactPath, data: { ...data, applied: true, changedFiles: changed.length } };
}));
