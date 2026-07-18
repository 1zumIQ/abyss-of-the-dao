import { describe, expect, it } from '@jest/globals';

import { encodeAuthoringDraftForStorage } from './draft-storage';

const draft = {
  version: '',
  displayName: 'Snow',
  summary: '',
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  entries: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
};

describe('authoring draft storage encoding', () => {
  it('is deterministic across object insertion order', () => {
    const first = encodeAuthoringDraftForStorage(draft);
    const second = encodeAuthoringDraftForStorage({
      assets: {},
      styles: {},
      readme: null,
      ordering: { styleOrder: [], regexOrder: [], worldbookOrder: [] },
      entries: {},
      conflicts: {},
      dependencies: { 'daoyuan.core': '^5.2.0' },
      summary: '',
      displayName: 'Snow',
      version: '',
    });

    expect(second.canonicalJson).toBe(first.canonicalJson);
    expect(second.contentHash).toBe(first.contentHash);
    expect(second.payloadBytes).toBe(Buffer.byteLength(first.canonicalJson, 'utf8'));
  });

  it('encodes only the current strict versioned envelope', () => {
    expect(encodeAuthoringDraftForStorage(draft).envelope).toEqual({
      schemaVersion: 1,
      data: draft,
    });
  });
});
