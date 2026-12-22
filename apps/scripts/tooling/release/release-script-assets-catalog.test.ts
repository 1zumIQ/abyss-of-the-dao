// @vitest-environment node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { datasetIndexCodec } from '@daoyuan/data/artifacts';
import { buildCatalogData } from '@daoyuan/data/catalog-build';
import { catalogDataPackageRoot } from '@daoyuan/data/paths';
import { expect, it, vi, type TestContext } from 'vitest';
import { resolveScriptReleaseArgs, runScriptRelease } from './release-script-assets';

// The catalog's generatedAt is its newest source commit. Finding that commit
// walks this repository's history with whole-tree diffs, which took most of
// this test's minute; build-data-timestamps.test.ts proves that provenance. Here the
// sources are taken to be as old as the checked-in catalog.
const sourceHistory = vi.hoisted(() => ({ newestCommitAt: undefined as Date | undefined }));
vi.mock('@daoyuan/data/catalog-sources', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/data/catalog-sources')>(),
  getGeneratedAtForSourceFiles: () => {
    if (sourceHistory.newestCommitAt === undefined) throw new Error('The fixture sets the source history');
    return sourceHistory.newestCommitAt;
  },
}));

const catalogIndex = 'generated/catalog/v54/index.json';

function createCatalogRelease({ onTestFinished }: TestContext) {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'script-release-catalog-'));
  onTestFinished(() => fs.rmSync(checkout, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', ['-C', checkout, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
  const commit = () => {
    git('add', '.');
    git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Fixture catalog');
  };

  // Use the checked-in bytes so a timestamp change is visible on the first build.
  fs.cpSync(path.join(catalogDataPackageRoot, 'generated'), path.join(checkout, 'generated'), { recursive: true });
  git('init', '-q');
  git('config', 'user.name', 'Scripts test');
  git('config', 'user.email', 'scripts@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  commit();

  const indexPath = path.join(checkout, catalogIndex);
  const originalIndex = fs.readFileSync(indexPath, 'utf8');
  const index = datasetIndexCodec.decode(JSON.parse(originalIndex) as unknown).data;
  const publishAssets = vi.fn(async () => undefined);
  const generate = async () => {
    sourceHistory.newestCommitAt = new Date(index.generatedAt);
    const buildLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      await buildCatalogData({ outputRoot: checkout });
    } finally {
      buildLog.mockRestore();
      sourceHistory.newestCommitAt = undefined;
    }
  };
  const release = (channel: 'preview' | 'prod', {
    buildData = async () => undefined,
    buildScript = () => undefined,
  }: { buildData?: () => Promise<void>; buildScript?: () => void } = {}) => (
    runScriptRelease(resolveScriptReleaseArgs({ channel, appOrigin: 'https://release.example.invalid' }), {
      getGitStatus: async () => git('status', '--porcelain'),
      getGitSha: async () => git('rev-parse', 'HEAD'),
      readWorkshopDymodPublicKeyRegistry: () => ({ value: '{}', source: 'fixture' }),
      readWorkshopPublicSentryDsn: () => undefined,
      log: () => undefined,
      environment: {},
      runPnpm: async ([command]) => {
        if (command === 'build:data') await buildData();
        if (command === 'build:script') buildScript();
      },
      publishAssets,
    })
  );

  return { checkout, commit, generate, git, index, indexPath, originalIndex, publishAssets, release };
}

it('keeps a failed Production bundle retryable with a clean catalog', async (context) => {
  const { git, publishAssets, release } = createCatalogRelease(context);
  const failure = new Error('Fixture bundler failure');

  await expect(release('prod', { buildScript: () => { throw failure; } }))
    .rejects.toHaveProperty('cause', failure);
  expect(git('status', '--porcelain')).toBe('');
  expect(publishAssets).not.toHaveBeenCalled();

  await release('prod');
  expect(publishAssets).toHaveBeenCalledOnce();
});

it('repairs a stale tracked catalog in Preview and blocks Production until it is reconciled', async (context) => {
  const { checkout, commit, generate, git, index, indexPath, originalIndex, publishAssets, release } = createCatalogRelease(context);
  fs.writeFileSync(indexPath, `${JSON.stringify(datasetIndexCodec.encode({
    ...index, stats: { ...index.stats, characterCount: 0 }, characters: [],
  }), null, 2)}\n`);
  commit();
  const notesPath = path.join(checkout, 'operator-notes.txt');
  fs.writeFileSync(notesPath, 'Unrelated local work must survive.\n');

  await release('preview', { buildData: generate });
  expect(git('diff', '--name-only')).toBe(catalogIndex);
  expect(fs.readFileSync(indexPath, 'utf8')).toBe(originalIndex);
  expect(fs.readFileSync(notesPath, 'utf8')).toBe('Unrelated local work must survive.\n');
  fs.unlinkSync(notesPath);
  await expect(release('prod')).rejects.toThrow('requires a clean Git worktree before building');
  expect(git('status', '--porcelain')).toBe(` M ${catalogIndex}`);
  expect(publishAssets).toHaveBeenCalledOnce();
}, 60_000);
