import { describe, expect, it } from 'vitest';

import {
  decodeVinextPatchManifest,
  verifyVinextPatches,
} from './verify-vinext-patches';

describe('vinext patch contract', () => {
  it('accepts the installed package capabilities', async () => {
    await expect(verifyVinextPatches()).resolves.toMatchObject({
      package: 'vinext',
      packageVersion: '1.0.0-beta.5',
    });
  });

  it('strips additive fields from the current manifest', () => {
    expect(decodeVinextPatchManifest({
      schemaVersion: 5,
      ignored: true,
      data: {
        package: 'vinext',
        packageVersion: '1.0.0-beta.5',
        capabilities: [
          'app-rsc-static-cache-headers',
          'intercepted-slot-persistence',
          'mounted-slot-prefetch-compatibility',
          'prefetch-interception-context',
          'route-group-interception-ownership',
          'canonical-navigation-rsc-cacheability',
          'browser-route-manifest-projection',
        ],
        ignored: true,
      },
    })).toEqual({
      package: 'vinext',
      packageVersion: '1.0.0-beta.5',
      capabilities: [
        'app-rsc-static-cache-headers',
        'intercepted-slot-persistence',
        'mounted-slot-prefetch-compatibility',
        'prefetch-interception-context',
        'route-group-interception-ownership',
        'canonical-navigation-rsc-cacheability',
        'browser-route-manifest-projection',
      ],
    });
  });

  it('rejects an incomplete patch capability set', () => {
    expect(() => decodeVinextPatchManifest({
      schemaVersion: 5,
      data: {
        package: 'vinext',
        packageVersion: '1.0.0-beta.5',
        capabilities: ['intercepted-slot-persistence'],
      },
    })).toThrow();
  });

  it('rejects an unknown future manifest', () => {
    expect(() => decodeVinextPatchManifest({
      schemaVersion: 6,
      data: {},
    })).toThrow();
  });
});
