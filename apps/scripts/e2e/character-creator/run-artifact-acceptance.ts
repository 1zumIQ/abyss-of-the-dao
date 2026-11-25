import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildCharacterCreator } from '../../tooling/build/build-character-creator';
import { startStreamingStaticServer } from '../streaming/static-server';

// The HTTP suite's isolated origin: no running Workshop fixture shares it.
const WORKSHOP_ORIGIN = 'https://workshop.example';
const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');

/** Runs one Character Creator package suite and resolves with its exit code. */
function runSuite(script: string, environment: Readonly<Record<string, string>>): Promise<number> {
  return new Promise((done, reject) => {
    const child = spawn('pnpm', ['--filter', '@daoyuan/character-creator', script], {
      cwd: repositoryRoot,
      env: { ...process.env, ...environment },
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code) => done(code ?? 1));
  });
}

const artifactDirectory = await mkdtemp(path.join(tmpdir(), 'daoyuan-character-creator-acceptance-'));
try {
  await buildCharacterCreator({ workshopOrigin: WORKSHOP_ORIGIN, outputDirectory: artifactDirectory });
  let exitCode = await runSuite('test:e2e:http-crypto', { CHARACTER_CREATOR_ARTIFACT_DIR: artifactDirectory });
  if (exitCode === 0) {
    const server = await startStreamingStaticServer(artifactDirectory);
    try {
      exitCode = await runSuite('test:e2e:visual', {
        OPENING_CREATOR_VISUAL_URL: `http://127.0.0.1:${server.port}/debug.html`,
      });
    } finally {
      await server.close();
    }
  }
  process.exitCode = exitCode;
} finally {
  await rm(artifactDirectory, { recursive: true, force: true });
}
