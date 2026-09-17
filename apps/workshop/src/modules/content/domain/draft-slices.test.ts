import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { authoringDraftSliceCodec, parseAuthoringDraftSlice } from './draft-slices';

describe('authoring draft slice compatibility', () => {
  it('reads frozen v1 slice envelopes and parses the shipped slice values', () => {
    // Frozen bytes of the shipped v1 slice writer; the current reader must
    // keep accepting them and parse their values with the shared field shapes.
    const frozenV1BasicSliceEnvelope = '{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.0.0","displayName":"示例包名","summary":"示例简介","tags":[]}}}';
    const basic = decodeFrozenBytes(authoringDraftSliceCodec, frozenV1BasicSliceEnvelope);
    expect(basic).toEqual({
      schemaVersion: 2,
      data: { present: true, value: { version: '1.0.0', displayName: '示例包名', summary: '示例简介', tags: [] } },
    });
    expect(parseAuthoringDraftSlice({ kind: 'basic', itemKey: '' }, basic.data)).toEqual({
      kind: 'basic',
      itemKey: '',
      present: true,
      value: { version: '1.0.0', displayName: '示例包名', summary: '示例简介', tags: [] },
    });

    const frozenV1OrderingSliceEnvelope = '{"schemaVersion":1,"data":{"present":true,"value":{"worldbookOrder":[],"regexOrder":[],"styleOrder":[]}}}';
    const ordering = decodeFrozenBytes(authoringDraftSliceCodec, frozenV1OrderingSliceEnvelope);
    expect(parseAuthoringDraftSlice({ kind: 'ordering', itemKey: '' }, ordering.data)).toEqual({
      kind: 'ordering',
      itemKey: '',
      present: true,
      value: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
    });
  });
});
