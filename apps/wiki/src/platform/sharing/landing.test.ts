import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import {
  resolveCachedDirectShareLanding,
  resolveCachedShortShareLanding,
} from './landing';

vi.mock('./share-store', () => ({
  defaultShareStore: { get: async () => null },
}));

describe('Wiki share landing navigation', () => {
  it('opens a shared historical character over the current gallery', async () => {
    const query = new URLSearchParams({ name: '林若悠', version: 'v49' });
    const result = await resolveCachedDirectShareLanding(query.toString());

    expect(result).toMatchObject({
      kind: 'ready',
      version: 'v49',
      backgroundVersion: DEFAULT_VERSION_KEY,
      modalClosePath: `/${DEFAULT_VERSION_KEY}`,
    });
  });

  it('returns an expired share to the current gallery', async () => {
    expect(await resolveCachedShortShareLanding('expired1')).toMatchObject({
      kind: 'expired',
      backgroundVersion: DEFAULT_VERSION_KEY,
      modalClosePath: `/${DEFAULT_VERSION_KEY}`,
    });
  });

  it('keeps invalid shares out of the modal navigation flow', async () => {
    expect(await resolveCachedDirectShareLanding('name=missing')).toEqual({
      kind: 'invalid',
      reason: 'version-required',
    });
  });
});
