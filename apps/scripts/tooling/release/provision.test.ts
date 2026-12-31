// @vitest-environment node
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { scripts } from './provision';
import { planScriptRelease, resolveScriptReleaseArgs } from './release-script-assets';

const buildScriptAssets = vi.hoisted(() => vi.fn());

vi.mock('../build/build-script-assets', async (importOriginal) => ({
  ...await importOriginal<typeof import('../build/build-script-assets')>(),
  buildScriptAssets,
}));

afterEach(() => {
  buildScriptAssets.mockReset();
});

function context(workspaceRoot: string) {
  return { workspaceRoot, repositoryRoot: workspaceRoot, environment: {}, log: () => undefined, signal: new AbortController().signal };
}

const registry = () => ({ value: '{}', source: 'fixture' });

describe('scripts.build', () => {
  it.each([
    ['preview', 'development'],
    ['prod', 'production'],
  ] as const)('reads the %s channel from the .env.%s files', async (channel, mode) => {
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'daoyuan-scripts-env-'));
    await writeFile(join(workspaceRoot, '.env.development'), 'DAOYUAN_ENV_FILE=development\n');
    await writeFile(join(workspaceRoot, '.env.production'), 'DAOYUAN_ENV_FILE=production\n');
    buildScriptAssets.mockResolvedValue({ channel, releaseId: 'release', generatedAt: '', assetOrigin: '', appOrigin: '' });

    await scripts.build(channel, context(workspaceRoot));

    expect(buildScriptAssets).toHaveBeenCalledWith(expect.objectContaining({
      channel,
      environment: expect.objectContaining({ DAOYUAN_ENV_FILE: mode }),
    }));
  });
});

describe('scripts.cacheRulesAccess', () => {
  it('blocks without a zone', async () => {
    // An empty workspace keeps the developer's Scripts env files out of the test.
    await expect(scripts.cacheRulesAccess(undefined, context('/nonexistent')))
      .rejects.toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_ZONE_ID'] });
  });
});

describe('resolveScriptReleaseArgs', () => {
  it('defaults Production origins and requires a Preview app origin', () => {
    expect(resolveScriptReleaseArgs({ channel: 'prod' })).toEqual({
      channel: 'prod',
      canonicalOrigin: 'https://daoyuan.mayuworld.com',
      appOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      allowDirty: false,
    });
    expect(() => resolveScriptReleaseArgs({ channel: 'preview' })).toThrow('requires --app-origin');
  });
});

describe('planScriptRelease', () => {
  it('reports the steps and the blockers a release would stop on', async () => {
    const plan = await planScriptRelease(resolveScriptReleaseArgs({ channel: 'prod' }), {
      getGitStatus: async () => ' M file.ts',
      readWorkshopDymodPublicKeyRegistry: () => undefined,
      readWorkshopPublicSentryDsn: () => undefined,
      environment: {},
    });
    expect(plan).toMatchObject({
      steps: ['build:data', 'build:script', 'publish:script'],
      cleanTreeRequired: true,
      worktreeClean: false,
      trustRootSource: null,
      sentry: false,
    });
    expect(plan.blockers).toEqual([
      'Production script release requires a clean Git worktree before building.',
      expect.stringContaining('public key registry is required for prod release builds'),
    ]);
  });

  it('includes Sentry steps only when a DSN and upload credentials resolve', async () => {
    const args = resolveScriptReleaseArgs({ channel: 'preview', appOrigin: 'https://preview.example' });
    const dsn = () => ({ value: 'https://browser@example.ingest.sentry.io/2', source: 'fixture' });
    const ready = await planScriptRelease(args, {
      getGitStatus: async () => '',
      readWorkshopDymodPublicKeyRegistry: registry,
      readWorkshopPublicSentryDsn: dsn,
      environment: { SENTRY_AUTH_TOKEN: 'token' },
    });
    expect(ready).toMatchObject({ cleanTreeRequired: false, trustRootSource: 'fixture', sentry: true, blockers: [] });
    expect(ready.steps).toEqual(['build:data', 'build:script', 'sentry:source-maps', 'publish:script', 'sentry:release']);
    const blocked = await planScriptRelease(args, {
      getGitStatus: async () => '',
      readWorkshopDymodPublicKeyRegistry: registry,
      readWorkshopPublicSentryDsn: dsn,
      environment: { SENTRY_AUTH_TOKEN: '' },
    });
    expect(blocked).toMatchObject({ sentry: true, steps: ready.steps });
    expect(blocked.blockers).toEqual([expect.stringContaining('SENTRY_AUTH_TOKEN is required')]);
  });
});
