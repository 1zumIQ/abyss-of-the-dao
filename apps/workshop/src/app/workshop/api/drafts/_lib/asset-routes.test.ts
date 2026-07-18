import { describe, expect, it } from '@jest/globals';

import * as draftAssetRoute from '../[draftId]/assets/[assetId]/route';

describe('Workshop draft asset Route Handler wiring', () => {
  it('keeps PATCH and DELETE on the dynamic Node runtime', () => {
    expect(draftAssetRoute.runtime).toBe('nodejs');
    expect(draftAssetRoute.dynamic).toBe('force-dynamic');
    expect(draftAssetRoute.PATCH).toEqual(expect.any(Function));
    expect(draftAssetRoute.DELETE).toEqual(expect.any(Function));
  });
});
