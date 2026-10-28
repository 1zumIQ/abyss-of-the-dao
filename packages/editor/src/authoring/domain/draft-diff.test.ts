import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  workshopAuthoringDraftDiffTransportCodec,
  workshopAuthoringDraftDiffTransportResponseSchemaV2,
} from './draft-diff';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
/** Frozen v1 draft diff bytes of a script-free Draft. */
const frozenDraftDiffV1 = `{"schemaVersion":1,"data":{"draftId":"${draftId}","revision":7,"diff":{"isInitialRelease":false,"baselinePackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.0.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"currentPackage":{"type":"mod","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","version":"1.1.0","displayName":"Snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packageChanges":[{"kind":"changed","pointer":"/summary","before":"Old","after":"New"}],"relationChanges":[],"entryChanges":[{"kind":"changed","entryId":"entry_01890d57-02d8-7cc1-98a1-123456789ac3","beforeType":"regex","afterType":"regex","beforeIndex":0,"afterIndex":0,"moved":false,"fieldChangeCount":1,"fieldChanges":[{"kind":"changed","pointer":"/content/findRegex"}],"fieldChangesTruncated":false}],"assetChanges":[],"readmeChange":null,"styleChanges":[],"summary":{"packageFieldChanges":1,"relationChanges":0,"entryChanges":1,"assetChanges":0,"textFileChanges":0},"sections":{"packageChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"relationChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"entryChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"entryFieldChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"valueChanges":{"totalCount":1,"visibleCount":1,"truncated":false},"assetChanges":{"totalCount":0,"visibleCount":0,"truncated":false},"styleChanges":{"totalCount":0,"visibleCount":0,"truncated":false}}}}}`;

describe('Workshop authoring draft diff HTTP lineage', () => {
  it('reads frozen v1 bytes unchanged and writes v2', () => {
    const decoded = decodeFrozenBytes(workshopAuthoringDraftDiffTransportCodec, frozenDraftDiffV1);
    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data).toMatchObject({ draftId, revision: 7 });
    expect(workshopAuthoringDraftDiffTransportCodec.encode(decoded.data)).toEqual(decoded);
    expect(workshopAuthoringDraftDiffTransportResponseSchemaV2.parse(decoded)).toEqual(decoded);
  });

  it('admits script entry changes only in v2 at entry-content 2', () => {
    const { data } = decodeFrozenBytes(workshopAuthoringDraftDiffTransportCodec, frozenDraftDiffV1);
    expect(data.diff.contentVersion).toBe(1);
    const scripted = {
      ...data,
      diff: {
        ...data.diff,
        contentVersion: 2,
        entryChanges: data.diff.entryChanges.map((change) => (
          change.kind === 'changed' ? { ...change, beforeType: 'script', afterType: 'script' } : change
        )),
      },
    };
    expect(workshopAuthoringDraftDiffTransportCodec.decode({ schemaVersion: 2, data: scripted }).data)
      .toEqual(scripted);
    expect(workshopAuthoringDraftDiffTransportCodec.safeDecode({
      schemaVersion: 2, data: { ...scripted, diff: { ...scripted.diff, contentVersion: 1 } },
    }).success).toBe(false);
    expect(workshopAuthoringDraftDiffTransportCodec.safeDecode({ schemaVersion: 1, data: scripted }).success)
      .toBe(false);
    expect(workshopAuthoringDraftDiffTransportCodec.safeDecode({ schemaVersion: 3, data }).success).toBe(false);
  });
});
