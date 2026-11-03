// @vitest-environment node
import { scriptsPublishContract } from '@daoyuan/ops-cli/contracts/scripts';
import { describe, expect, it } from 'vitest';

describe('scripts.scripts.publish', () => {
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
