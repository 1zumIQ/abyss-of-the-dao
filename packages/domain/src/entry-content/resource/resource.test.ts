import { describe, expect, it, vi } from 'vitest';

import { regexEntrySchemaV1, scriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

import {
  draftEntryResourceReferenceMembers,
  EntryContentResourceMismatchError,
  materializeWorkshopEntries,
  materializeWorkshopEntryResource,
  parseEntryContentResource,
  seedWorkshopEntryResourceMetadata,
  type DraftRegexEntryReference,
  releasedEntryResourceReferenceMembers,
  type EntryContentResolver,
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES,
  WORKSHOP_ENTRY_SOURCE_MAX_BYTES,
  workshopEntryResourceNativeBytesLowerBound,
} from './index';
import { WORKSHOP_ENTRY_CONTENT_VERSIONS } from '@daoyuan/domain/entry-content';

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

  it('admits exactly the names the native bodies admit', () => {
    const longName = 'n'.repeat(300);
    expect(regexEntrySchemaV1.safeParse({ ...regexContent, scriptName: longName }).success).toBe(true);
    expect(scriptEntrySchemaV1.shape.name.safeParse(longName).success).toBe(true);
    const script = { type: 'script', name: longName, enabled: true, source } as const;
    for (const members of [draftEntryResourceReferenceMembers, releasedEntryResourceReferenceMembers]) {
      expect(members.regex.parse({ ...reference, name: longName }).name).toBe(longName);
      expect(members.script.parse(script).name).toBe(longName);
    }
    expect(draftEntryResourceReferenceMembers.regex.safeParse({ ...reference, name: '' }).success).toBe(true);
    expect(releasedEntryResourceReferenceMembers.regex.safeParse({ ...reference, name: '' }).success).toBe(false);
  });

  it('bounds a resource by the authoring entry budget plus its exact version tag', () => {
    // Canonical JSON sorts members, so the tag lands between `content` and `type`.
    const inline = JSON.stringify({ content: 'x', type: 'script' }).length;
    const tags = WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => (
      JSON.stringify({ content: 'x', contentVersion: version, type: 'script' }).length - inline
    ));
    expect(Math.max(...tags)).toBe(WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES);
    expect(WORKSHOP_ENTRY_CONTENT_MAX_BYTES).toBe(WORKSHOP_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES);
    // The literal the database CHECKs freeze for entry-content objects and upload intents.
    expect(WORKSHOP_ENTRY_CONTENT_MAX_BYTES).toBe(3_145_747);
  });

  it('bounds the native bytes of every reference from its recorded length alone', () => {
    const wire = JSON.stringify({ content: regexContent, contentVersion: 2, type: 'regex' });
    const native = JSON.stringify(regexContent).length;
    const sized = { ...reference, source: { ...source, byteLength: wire.length } };
    const shared: DraftRegexEntryReference = { ...sized, name: 'Shared object' };
    const bound = workshopEntryResourceNativeBytesLowerBound({ a: sized, b: shared, c: { type: 'worldbook' } });
    expect(bound).toBe(2 * (native - (WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES - ',"contentVersion":2'.length)));
    expect(bound).toBeLessThanOrEqual(2 * native);
  });
});
