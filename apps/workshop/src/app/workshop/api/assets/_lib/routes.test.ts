import { describe, expect, it } from 'vitest';

import * as privatePreviewRoute from '../private/[privateObjectId]/route';
import * as contentVersionedDraftAssetPreviewRoute from '../../drafts/[draftId]/assets/[assetId]/preview/[contentVersion]/route';
import * as attachRoute from '../upload-intents/[uploadIntentId]/attach/route';
import * as normalizeRoute from '../upload-intents/[uploadIntentId]/normalize/route';
import * as beginRoute from '../upload-intents/route';

describe('Workshop asset Route Handler wiring', () => {
  it.each([
    ['begin upload', beginRoute.runtime, beginRoute.dynamic, beginRoute.POST],
    ['normalize upload', normalizeRoute.runtime, normalizeRoute.dynamic, normalizeRoute.POST],
    ['attach image', attachRoute.runtime, attachRoute.dynamic, attachRoute.POST],
    [
      'private preview',
      privatePreviewRoute.runtime,
      privatePreviewRoute.dynamic,
      privatePreviewRoute.GET,
    ],
    [
      'content-versioned Draft asset preview',
      contentVersionedDraftAssetPreviewRoute.runtime,
      contentVersionedDraftAssetPreviewRoute.dynamic,
      contentVersionedDraftAssetPreviewRoute.GET,
    ],
  ] as const)('keeps %s on the dynamic Node runtime', (_name, runtime, dynamic, handler) => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(handler).toEqual(expect.any(Function));
  });

  it('gives image normalization an explicit long-running function budget', () => {
    expect(normalizeRoute.maxDuration).toBe(300);
  });
});
