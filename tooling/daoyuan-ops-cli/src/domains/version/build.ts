import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';

import { defineOperation } from '../../kernel/operation';
import { versionBuildContract } from './contract';

/** Generated catalog, search, term-index and Modal outputs the builds write. */
const GENERATED_OUTPUTS = ['packages/data/generated', 'apps/wiki/src/features/modal/assets/generated'] as const;

function porcelain(repositoryRoot: string, paths: readonly string[]): string[] {
  return execFileSync('git', ['-C', repositoryRoot, 'status', '--porcelain', '--untracked-files=all', '--', ...paths], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).split('\n').filter(Boolean).map((line) => line.slice(3));
}

/**
 * The catalog `generatedAt` is the newest source commit time of its inputs,
 * so uncommitted inputs must be committed first (or the canonical
 * SOURCE_DATE_EPOCH supplied); wall-clock time is never used. The builds are
 * their owners' entries: `build:data` (version-artifact check, catalog,
 * search and term-index data, Wiki public copies) and the Wiki Modal sync.
 */
export default defineOperation(versionBuildContract, async (input, context) => {
  const inputs = context.subject.provision.timestampInputs().map((path) => relative(context.repositoryRoot, path));
  const uncommitted = await context.steps.run('check-inputs', async () => porcelain(context.repositoryRoot, inputs));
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
  // Each build resolves its own workspace's tsconfig paths, not this worker's.
  const { TSX_TSCONFIG_PATH: _workerTsconfig, ...environment } = context.environment;
  await context.steps.run('build-data', () => runCommand('pnpm', ['-s', 'build:data'], { cwd: context.repositoryRoot, environment }));
  // The Modal sync needs an explicit Wiki platform; the repository default build is Cloudflare.
  await context.steps.run('sync-modal', () => runCommand('pnpm', ['-s', '--filter', '@daoyuan/wiki', 'sync:catalog-public'], {
    cwd: context.repositoryRoot,
    environment: { DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare', ...environment },
  }));
  const changed = porcelain(context.repositoryRoot, GENERATED_OUTPUTS);
  const artifactPath = await context.artifacts.writeJson('changed-files.json', changed);
  return { status: 'passed', artifactPath, data: { ...data, applied: true, changedFiles: changed.length } };
});
