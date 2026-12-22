import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it, vi } from 'vitest';

import { localPreviewReplacementTargetKey, type LocalPreviewReplacementTarget } from '@daoyuan/previewer/domain/replacements';

import { respondToLocalPreviewDetailRequest } from './runtime-detail';

const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.realm' };
const merged: LocalPreviewReplacementTarget = {
  target,
  kind: 'worldbook',
  ownerVersion: '5.5.0',
  declarations: [{ packageId: 'example.qingyun', version: '0.9.4', entryId: 'patch_realm' }],
  status: 'merged',
  content: { displayName: 'Realm', images: [], worldbook: { ...createDymodTestWorldbook(), content: '金丹、元婴四境。' } },
  changes: [],
};

function respond(replacementOriginal: (item: LocalPreviewReplacementTarget) => unknown) {
  return respondToLocalPreviewDetailRequest(
    { channel: 'local-preview-detail', requestId: 'r1', sessionRevision: 3, kind: 'replacement-body', target },
    {
      latestRevision: 3,
      replacements: {
        comparisons: new Map([[localPreviewReplacementTargetKey(target), { after: merged, contentChanged: true }]]),
        proposed: null,
        observed: new Map(),
        restores: new Set(),
        restorable: new Set(),
      },
      reportFailure: vi.fn(() => '01890d57-02d8-4cc1-98a1-123456789302'),
      replacementOriginal: replacementOriginal as never,
      restoreChanges: () => null,
      interactionNode: () => null,
      readPackageContent: () => undefined,
    },
  );
}

describe('respondToLocalPreviewDetailRequest', () => {
  it('answers a merged replacement with its combined body and the published original it changes', () => {
    const replacementOriginal = vi.fn(() => ({ worldbook: { content: '金丹三境。' } }));
    expect(respond(replacementOriginal)).toMatchObject({
      status: 'success',
      result: { kind: 'replacement-body', detail: { target, original: '金丹三境。', body: '金丹、元婴四境。' } },
    });
    expect(replacementOriginal).toHaveBeenCalledWith(merged);
  });

  it('answers no body when the published original is unavailable', () => {
    expect(respond(() => null)).toMatchObject({ status: 'error', code: 'ENTRY_NOT_FOUND' });
  });
});
