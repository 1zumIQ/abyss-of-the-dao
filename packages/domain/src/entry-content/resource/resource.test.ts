import { runPromise } from '@daoyuan/effect-kit/run';
import { materializeWorkshopEntries } from '@daoyuan/domain/submission/materialize';
import { describe, expect, it, vi } from 'vitest';

import { regexEntrySchemaV1, scriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';

import {
  draftEntryResourceReferenceMembers,
  EntryContentResourceMismatchError,
  entryContentResourceSchemaV1,
  materializeWorkshopEntryResource,
  materializeReplacement,
  parseEntryContentResource,
  seedWorkshopEntryResourceMetadata,
  type DraftRegexEntryReference,
  releasedEntryResourceReferenceMembers,
  type EntryContentResolver,
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES,
  WORKSHOP_ENTRY_SOURCE_MAX_BYTES,
  workshopAuthoringEntryUnion,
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
    const entries = await runPromise(materializeWorkshopEntries({ a: reference, b: { ...reference, name: 'Second' }, c: inline }, 2, { read }, (_, entry) => entry));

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
    expect(WORKSHOP_ENTRY_CONTENT_MAX_BYTES).toBe(6_291_475);
  });
});

describe('entry content resources with entry operations', () => {
  const replacement = {
    type: 'regex',
    operation: 'replace',
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' },
    patch: [{ op: 'replace', path: '/findRegex', value: 'snow' }],
  } as const;

  it('stores a body only under a body vocabulary, never with an operation', () => {
    for (const contentVersion of [1, 2, 3]) {
      expect(entryContentResourceSchemaV1.safeParse({ ...resource, contentVersion }).success).toBe(true);
    }
    expect(() => parseEntryContentResource('regex', { ...resource, contentVersion: 4 })).toThrow();
    expect(() => parseEntryContentResource('regex', { ...resource, contentVersion: 3, operation: 'add' })).toThrow();
  });

  it.each(['draft', 'released'] as const)('keeps %s Regex and script additions as references that state their operation', (form) => {
    const schema = workshopAuthoringEntryUnion(4, form);
    const script = { type: 'script', operation: 'add', name: 'Counter', enabled: true, source } as const;
    expect(schema.safeParse({ ...reference, operation: 'add' }).success).toBe(true);
    expect(schema.safeParse(script).success).toBe(true);
    expect(schema.safeParse(reference).success).toBe(false);
    expect(schema.safeParse({ type: 'regex', operation: 'add', content: regexContent }).success).toBe(false);
  });

  it.each(['draft', 'released'] as const)('stores only %s entity replacements inline', (form) => {
    const schema = workshopAuthoringEntryUnion(4, form);
    for (const type of ['worldbook', 'character', 'regex', 'script'] as const) {
      const fields = { type, operation: 'replace', target: { packageId: 'daoyuan.core', entryId: `daoyuan.${type}.snow` } };
      const stored = type === 'regex' || type === 'script';
      expect(schema.safeParse({ ...fields, patch: replacement.patch }).success).toBe(!stored);
      expect(schema.safeParse({ ...fields, source }).success).toBe(stored);
    }
    expect(schema.safeParse({ ...replacement, source }).success).toBe(false);
  });

  it('keeps references of versions without operations free of the field', () => {
    const schema = workshopAuthoringEntryUnion(3, 'draft');
    expect(schema.safeParse(reference).success).toBe(true);
    expect(schema.safeParse({ ...reference, operation: 'add' }).success).toBe(false);
    expect(schema.safeParse(replacement).success).toBe(false);
  });

  it('materializes a reference that states its operation into an addition', () => {
    expect(materializeWorkshopEntryResource({ ...reference, operation: 'add' }, resource as never, 4)).toEqual({
      type: 'regex',
      operation: 'add',
      content: { ...regexContent, id: regexId, scriptName: 'Effective', disabled: false },
    });
  });

  it('materializes only the matching operation and resource kind', async () => {
    const { patch, ...fields } = replacement;
    const stored = { ...fields, source };
    const edits = entryContentResourceSchemaV1.parse({ contentVersion: 4, type: 'regex', patch });
    const entries = await runPromise(materializeWorkshopEntries(
      { replaced: stored }, 4, { read: async () => edits }, (_, entry) => entry,
    ));
    expect(entries.replaced).toEqual(replacement);
    expect(() => materializeReplacement(stored, entryContentResourceSchemaV1.parse(resource)))
      .toThrow(EntryContentResourceMismatchError);
    expect(() => materializeReplacement(stored, entryContentResourceSchemaV1.parse({ ...edits, type: 'script' })))
      .toThrow(EntryContentResourceMismatchError);
    expect(() => materializeWorkshopEntryResource(reference, edits, 4)).toThrow(EntryContentResourceMismatchError);
  });
});
