import { describe, expect, it } from 'vitest';

import { shouldAttachClientReuseManifestToNavigation } from '../../node_modules/vinext/dist/server/app-browser-client-reuse-manifest.js';

describe('vinext client reuse cache policy', () => {
  it('keeps canonical navigation independent from visible client state', () => {
    expect(shouldAttachClientReuseManifestToNavigation({
      interceptionContext: null,
      mountedSlotsHeader: null,
    })).toBe(false);
  });

  it('retains client reuse for already-private contextual navigation', () => {
    expect(shouldAttachClientReuseManifestToNavigation({
      interceptionContext: '/v53',
      mountedSlotsHeader: null,
    })).toBe(true);
    expect(shouldAttachClientReuseManifestToNavigation({
      interceptionContext: null,
      mountedSlotsHeader: 'slot:modal:/(route-modal)',
    })).toBe(true);
  });
});
