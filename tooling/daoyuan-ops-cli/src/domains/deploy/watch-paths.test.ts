import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { gitHistory } from '../../kernel/testing/git-history';
import { compareWatchedSources, watches } from './watch-paths';
import { runPromise } from '@daoyuan/effect-kit/run';

/** The Preview Workshop trigger's include rules, as Workers Builds stores them. */
const workshop = { includes: ['apps/workshop/*', 'packages/*', 'package.json', 'tooling/cli/**'], excludes: [] };

describe('watches', () => {
  it.each([
    ['apps/workshop/src/platform/image.ts', true],
    ['packages/agent-runtime/src/attempt-agent.ts', true],
    ['tooling/cli/src/operation.ts', true],
    ['package.json', true],
    ['apps/wiki/src/page.tsx', false],
    ['apps/workshop-legacy/index.ts', false],
    ['tooling/daoyuan-ops-cli/src/domains/deploy/wait.ts', false],
    ['docs/package.json', false],
  ])('applies the Workshop rules to %s', (file, watched) => {
    expect(watches(workshop, file)).toBe(watched);
  });

  it('applies excludes before includes', () => {
    expect(watches({ includes: ['*'], excludes: ['*.md'] }, 'docs/README.md')).toBe(false);
  });

  it('watches every path when a trigger sets no includes', () => {
    expect(watches({ includes: [], excludes: [] }, 'docs/README.md')).toBe(true);
  });
});

describe('compareWatchedSources', () => {
  let repository: string;

  afterEach(async () => {
    await rm(repository, { recursive: true, force: true });
  });

  async function history() {
    repository = await mkdtemp(join(tmpdir(), 'watch-paths-'));
    return gitHistory(repository);
  }

  it('lists only the watched files changed since the served commit', async () => {
    const repo = await history();
    const served = await repo.commit({ 'apps/workshop/a.ts': 'a', 'docs/notes.md': 'a' });
    await repo.commit({ 'docs/notes.md': 'b' });
    const candidate = await repo.commit({ 'apps/workshop/b.ts': 'a', 'tooling/daoyuan-ops-cli/x.ts': 'b' });
    expect(await runPromise(compareWatchedSources(repository, served, candidate, workshop))).toEqual({ known: true, watchedChanges: ['apps/workshop/b.ts'] });
  });

  it('counts a file moved out of the watch paths as a watched change', async () => {
    const repo = await history();
    const contents = 'export const moved = true;\n'.repeat(20);
    const served = await repo.commit({ 'apps/workshop/moved.ts': contents });
    const candidate = await repo.commit({ 'docs/moved.ts': contents }, ['apps/workshop/moved.ts']);
    expect(await runPromise(compareWatchedSources(repository, served, candidate, workshop))).toEqual({ known: true, watchedChanges: ['apps/workshop/moved.ts'] });
  });

  it('finds no watched change when a candidate touches only unwatched files', async () => {
    const repo = await history();
    const served = await repo.commit({ 'apps/workshop/a.ts': 'a' });
    const candidate = await repo.commit({ 'docs/notes.md': 'b' });
    expect(await runPromise(compareWatchedSources(repository, served, candidate, workshop))).toEqual({ known: true, watchedChanges: [] });
  });

  it.each([
    ['a commit missing from the repository', 'missing', 'fetch it'],
    ['a candidate older than the served commit', 'older', 'does not descend'],
  ])('leaves the comparison unknown for %s', async (_case, kind, reason) => {
    const repo = await history();
    const first = await repo.commit({ 'apps/workshop/a.ts': 'a' });
    const second = await repo.commit({ 'docs/notes.md': 'b' });
    const [served, candidate] = kind === 'missing' ? [first, 'c0ffee1234567890c0ffee1234567890c0ffee12'] : [second, first];
    expect(await runPromise(compareWatchedSources(repository, served, candidate, workshop))).toMatchObject({ known: false, reason: expect.stringContaining(reason) });
  });

  it('does not take a git that could not run for a missing commit', async () => {
    repository = await mkdtemp(join(tmpdir(), 'watch-paths-'));
    const commit = 'c0ffee1234567890c0ffee1234567890c0ffee12';
    expect(await runPromise(compareWatchedSources(repository, commit, commit, workshop, AbortSignal.abort())))
      .toMatchObject({ known: false, reason: expect.stringMatching(/could not compare .* was interrupted$/u) });
  });
});
