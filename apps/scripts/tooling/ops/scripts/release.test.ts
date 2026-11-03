// @vitest-environment node
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it } from 'vitest';

import { planScriptRelease, resolveScriptReleaseArgs } from '../../release/release-script-assets';
import release from './release';

const registry = () => ({ value: '{}', source: 'fixture' });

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
    });
    expect(plan).toMatchObject({
      steps: ['build:data', 'build:script', 'publish:script'],
      cleanTreeRequired: true,
      worktreeClean: false,
      trustRootSource: null,
      sentry: false,
    });
    expect(plan.blockers).toHaveLength(2);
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
  });
});

describe('scripts.scripts.release', () => {
  it('fails a Preview release without --app-origin before any step runs', async () => {
    const { context, steps } = await createTestOperationContext();
    await expect(release.run({ channel: 'preview', apply: false }, context)).rejects.toMatchObject({
      status: 'failed',
      missing: ['app-origin'],
    });
    expect(steps.map((step) => step.name)).toEqual(['resolve-release']);
  });
});
