// @vitest-environment node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/data/paths';
import { datasetIndexCodec } from '@daoyuan/data/artifacts';
import { expect, it } from 'vitest';
import { resolveScriptReleaseArgs, runScriptRelease } from './release-script-assets';

it('keeps Preview, a failed Production build and its retry clean without hiding real drift', async () => {
  const checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'script-release-catalog-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', checkout, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const commit = () => {
    git('add', '.');
    git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Fixture catalog');
  };
  try {
    // Commit the actual checked-in artifacts, not freshly generated fixtures:
    // the package-move timestamp regression must fail the very first release.
    fs.cpSync(path.join(catalogDataPackageRoot, 'generated'), path.join(checkout, 'generated'), { recursive: true });
    git('init', '-q');
    git('config', 'user.name', 'Scripts test');
    git('config', 'user.email', 'scripts@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    commit();
    const indexPath = path.join(checkout, 'generated/catalog/v54/index.json');
    const originalIndex = fs.readFileSync(indexPath, 'utf8');
    const index = datasetIndexCodec.decode(JSON.parse(originalIndex) as unknown).data;
    const epoch = String(Date.parse(index.generatedAt) / 1000);
    let failScriptBuild = false;
    let publications = 0;
    const runRelease = (channel: 'preview' | 'prod') => runScriptRelease(resolveScriptReleaseArgs({ channel, appOrigin: 'https://release.example.invalid' }), {
      getGitStatus: async () => git('status', '--porcelain'),
      getGitSha: async () => git('rev-parse', 'HEAD'),
      readWorkshopDymodPublicKeyRegistry: () => ({ value: '{}', source: 'fixture' }),
      readWorkshopPublicSentryDsn: () => undefined,
      log: () => undefined,
      runPnpm: async (args) => {
        if (args[0] === 'build:data') {
          // Execute the real generator with real source history. The explicit
          // canonical epoch also supports CI/source exports without full history.
          execFileSync('pnpm', ['--filter', '@daoyuan/data', 'build:data'], {
            cwd: monorepoRoot,
            env: { ...process.env, DATASET_OUTPUT_ROOT: checkout, SOURCE_DATE_EPOCH: epoch },
            stdio: 'pipe',
          });
        } else if (args[0] === 'build:script' && failScriptBuild) {
          throw new Error('Fixture bundler failure');
        } else if (args[0] === 'publish:script') {
          // No CDN/Sentry writes: only the data build and Git checks are real.
          publications++;
        }
      },
    });

    expect(git('status', '--porcelain')).toBe('');
    await runRelease('preview');
    expect(git('status', '--porcelain')).toBe('');
    failScriptBuild = true;
    await expect(runRelease('prod')).rejects.toThrow('failed at build:script');
    expect(git('status', '--porcelain')).toBe('');
    failScriptBuild = false;
    await runRelease('prod');
    expect(git('status', '--porcelain')).toBe('');
    expect(publications).toBe(2);

    // A stale tracked artifact is still corrected, and the resulting substantive
    // diff still blocks Production until the operator reconciles it.
    fs.writeFileSync(indexPath, `${JSON.stringify(datasetIndexCodec.encode({
      ...index, stats: { ...index.stats, characterCount: 0 }, characters: [],
    }), null, 2)}\n`);
    commit();
    const notesPath = path.join(checkout, 'operator-notes.txt');
    fs.writeFileSync(notesPath, 'Unrelated local work must survive.\n');
    await runRelease('preview');
    expect(git('diff', '--name-only')).toBe('generated/catalog/v54/index.json');
    expect(fs.readFileSync(indexPath, 'utf8')).toBe(originalIndex);
    expect(fs.readFileSync(notesPath, 'utf8')).toBe('Unrelated local work must survive.\n');
    // Isolate the generated diff so the unrelated untracked note cannot be
    // the reason Production rejects the checkout.
    fs.unlinkSync(notesPath);
    const status = git('status', '--porcelain');
    await expect(runRelease('prod')).rejects.toThrow('requires a clean Git worktree before building');
    expect(git('status', '--porcelain')).toBe(status);
    expect(publications).toBe(3);
  } finally {
    fs.rmSync(checkout, { recursive: true, force: true });
  }
}, 120_000);
