import { describe, expect, it } from 'vitest';

import type { ScriptsProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import { scriptsPublishContract, scriptsSyncRulesContract } from './contract';
import release from './release';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('scripts.publish', () => {
  const parse = (input: object) => scriptsPublishContract.input.safeParse({ allowDirty: false, apply: false, ...input });

  it('requires a Preview app origin unless it promotes an existing release', () => {
    expect(parse({ channel: 'preview' }).success).toBe(false);
    expect(parse({ channel: 'preview', appOrigin: 'https://preview.example' }).success).toBe(true);
    expect(parse({ channel: 'preview', promote: '20260707153022-a1b2c3d' }).success).toBe(true);
    expect(parse({ channel: 'prod' }).success).toBe(true);
  });

  it('accepts only release IDs it could have published', () => {
    expect(parse({ channel: 'prod', promote: 'latest' }).success).toBe(false);
    expect(parse({ channel: 'prod', promote: '../20260707153022-a1b2c3d' }).success).toBe(false);
  });
});

describe('scripts.sync-rules', () => {
  it('rejects --check with --apply while parsing the input', () => {
    expect(scriptsSyncRulesContract.input.safeParse({ check: true, apply: true }).success).toBe(false);
    expect(scriptsSyncRulesContract.input.safeParse({ check: true }).data).toEqual({ check: true, apply: false });
  });
});

describe('scripts.release', () => {
  it('fails a Preview release without --app-origin before any step runs', async () => {
    const provision = {
      resolveRelease: () => {
        throw new Error('Preview releases require --app-origin');
      },
    } as unknown as ScriptsProvision;
    const { context, steps } = await createTestCapabilityContext({ provision });
    await expect(runPromise(release.run({ channel: 'preview', apply: false }, context))).rejects.toMatchObject({
      status: 'failed',
      missing: ['app-origin'],
    });
    expect(steps.map((step) => step.name)).toEqual(['resolve-release']);
  });
});
