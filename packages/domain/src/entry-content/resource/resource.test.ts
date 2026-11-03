import { describe, expect, it, vi } from 'vitest';

import {
  EntryContentResourceMismatchError,
  materializeWorkshopEntries,
  materializeWorkshopEntryResource,
  parseEntryContentResource,
  seedWorkshopEntryResourceMetadata,
  type DraftRegexEntryReference,
  type EntryContentResolver,
} from './index';

const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const regexContent = {
  id: '7fa85f64-5717-4562-b3fc-2c963f66afa6', scriptName: 'Imported', disabled: true, runOnEdit: false, findRegex: 'a',
  trimStrings: [], replaceString: 'b', placement: [1], substituteRegex: 0, minDepth: null, maxDepth: null,
  markdownOnly: false, promptOnly: false,
};
const resource = { contentVersion: 1, type: 'regex', content: regexContent } as const;
const source = {
  kind: 'draft_private', privateObjectId: '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f', blobId: `sha256:${'e'.repeat(64)}`, byteLength: 10,
} as const;
const reference: DraftRegexEntryReference = { type: 'regex', name: 'Effective', enabled: true, localId: regexId, source };

describe('entry content resources', () => {
  it('seeds metadata from the imported native body', () => {
    expect(seedWorkshopEntryResourceMetadata(parseEntryContentResource('regex', resource))).toEqual({
      name: 'Imported', enabled: false, localId: regexContent.id,
    });
  });

  it('projects exactly the reference metadata onto the immutable body', () => {
    expect(materializeWorkshopEntryResource(reference, resource as never, 2)).toEqual({
      type: 'regex',
      content: { ...regexContent, id: regexId, scriptName: 'Effective', disabled: false },
    });
  });

  it('rejects a resource of another kind or a newer entry-content version', () => {
    expect(() => parseEntryContentResource('script', resource)).toThrow(EntryContentResourceMismatchError);
    const script = { ...reference, type: 'script' } as never;
    expect(() => materializeWorkshopEntryResource(script, resource as never, 2)).toThrow(EntryContentResourceMismatchError);
    expect(() => materializeWorkshopEntryResource(reference, { ...resource, contentVersion: 2 } as never, 1))
      .toThrow(EntryContentResourceMismatchError);
  });

  it('reads each shared object once while materializing entries', async () => {
    const read = vi.fn<EntryContentResolver['read']>(async () => resource as never);
    const inline = { type: 'worldbook', content: {} };
    const entries = await materializeWorkshopEntries({ a: reference, b: { ...reference, name: 'Second' }, c: inline }, 2, { read });

    expect(read).toHaveBeenCalledTimes(1);
    expect(entries.c).toBe(inline);
    expect(entries.b).toMatchObject({ content: { scriptName: 'Second' } });
  });
});
