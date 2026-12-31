import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  assertWorkersBuildArtifact,
  containedArtifactPath,
  resolveWorkersBuildArtifactPath,
  workersDeployArguments,
} from './artifact';

let projectRoot: string;

beforeEach(async () => {
  projectRoot = await mkdtemp(join(tmpdir(), 'workers-builds-'));
});

afterEach(async () => {
  await rm(projectRoot, { recursive: true, force: true });
});

describe('containedArtifactPath', () => {
  it('accepts paths strictly inside the root, including names that start with two dots', () => {
    expect(containedArtifactPath('/r/dist/server', '/r/dist', '../client')).toBe('/r/dist/client');
    expect(containedArtifactPath('/r/dist', '/r/dist', '..cache/index.js')).toBe('/r/dist/..cache/index.js');
  });

  it('rejects escapes, absolute paths outside the root and the root itself', () => {
    expect(containedArtifactPath('/r/dist/server', '/r/dist', '../../src')).toBeNull();
    expect(containedArtifactPath('/r/dist', '/r/dist', '/etc/passwd')).toBeNull();
    expect(containedArtifactPath('/r/dist', '/r/dist', '')).toBeNull();
    expect(containedArtifactPath('/r/dist/server', '/r/dist', '..')).toBeNull();
  });
});

async function writeArtifact(config: Record<string, unknown>): Promise<void> {
  await mkdir(join(projectRoot, 'dist/server'), { recursive: true });
  await mkdir(join(projectRoot, 'dist/client'), { recursive: true });
  await writeFile(join(projectRoot, 'dist/server/index.js'), '');
  await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify(config));
}

const validConfig = { name: 'daoyuan-app', keep_vars: true, main: 'index.js', assets: { directory: '../client' } };

describe('Workers Builds artifact', () => {
  it('contains entry paths in dist/server and asset paths in dist', () => {
    const artifact = { projectRoot, label: 'Test' };
    expect(resolveWorkersBuildArtifactPath(artifact, 'index.js', 'server')).toBe(join(projectRoot, 'dist/server/index.js'));
    expect(resolveWorkersBuildArtifactPath(artifact, '../client', 'dist')).toBe(join(projectRoot, 'dist/client'));
    expect(() => resolveWorkersBuildArtifactPath(artifact, '../client', 'server'))
      .toThrow('Generated Test Workers Builds artifact path is invalid');
    expect(() => resolveWorkersBuildArtifactPath(artifact, '../../src', 'dist'))
      .toThrow('Generated Test Workers Builds artifact path is invalid');
    expect(() => resolveWorkersBuildArtifactPath(artifact, '/etc', 'dist'))
      .toThrow('Generated Test Workers Builds artifact path is invalid');
  });

  it('accepts a built artifact for the expected Worker', async () => {
    await writeArtifact(validConfig);
    await expect(assertWorkersBuildArtifact({ projectRoot, label: 'Test' }, 'daoyuan-app')).resolves.toBeUndefined();
  });

  it('tells a missing build, another Worker, a missing entry and each invalid configuration apart', async () => {
    const artifact = { projectRoot, label: 'Test' };
    await expect(assertWorkersBuildArtifact(artifact, 'daoyuan-app')).rejects.toThrow('the build did not write it');
    await writeArtifact(validConfig);
    await expect(assertWorkersBuildArtifact(artifact, 'daoyuan-other'))
      .rejects.toThrow('Generated Test artifact targets another Workers Builds project');
    await writeArtifact({ ...validConfig, main: 'missing.js' });
    await expect(assertWorkersBuildArtifact(artifact, 'daoyuan-app'))
      .rejects.toThrow('Generated Test Workers Builds artifact is unavailable: the Worker entry is missing');
    await writeArtifact({ ...validConfig, keep_vars: false });
    await expect(assertWorkersBuildArtifact(artifact, 'daoyuan-app'))
      .rejects.toMatchObject({
        message: 'Generated Test Workers Builds configuration is invalid',
        cause: { issues: [{ path: ['keep_vars'] }] },
      });
    await writeFile(join(projectRoot, 'dist/server/wrangler.json'), '{"name": ');
    await expect(assertWorkersBuildArtifact(artifact, 'daoyuan-app')).rejects.toThrow(/is invalid: \w+ at offset \d+$/u);
  });

  it('publishes the generated configuration and keeps dashboard variables', () => {
    expect(workersDeployArguments({ projectRoot, label: 'Test' }, 'upload')).toEqual([
      'versions', 'upload', '--config', join(projectRoot, 'dist/server/wrangler.json'), '--cwd', projectRoot, '--keep-vars',
    ]);
    expect(workersDeployArguments({ projectRoot, label: 'Test' }, 'deploy')[0]).toBe('deploy');
  });
});
