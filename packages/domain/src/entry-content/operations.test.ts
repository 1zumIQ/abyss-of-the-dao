import { builtinDlcDefinitions } from '@daoyuan/content/workshop-identity';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  addWorkshopReplacementOwnerIssues,
  atCurrentWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  lowerWorkshopEntryOperations,
  lowestWorkshopEntryContentVersion,
  mapWorkshopEntryPatchImages,
  withWorkshopEntryOperations,
  workshopEntryBodyVersion,
  workshopEntryPatchAssetIds,
  workshopEntryReferenceUnion,
  workshopEntryUnion,
  workshopPatchedEntryContentSchema,
  workshopTaggedEntryBodyUnion,
  workshopTaggedEntryUnion,
  type WorkshopEntryContentForm,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_ENTRY_KINDS, type WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
const otherPackageId = `mod:pub_v1_${'b'.repeat(32)}.frost`;
const packageEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab1';
const secondAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab2';
const thirdAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab3';
const url = 'https://workshop-public.example/assets/snow.webp';

const entity = { displayName: 'Snow', worldbook: createDymodTestWorldbook(), images: [] };
const regex = {
  id: '550e8400-e29b-41d4-a716-446655440000', scriptName: 'Snow Regex', disabled: false, runOnEdit: true,
  findRegex: '/snow/g', trimStrings: [], replaceString: 'Snow', placement: [1], substituteRegex: 0,
  minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
};
const script = {
  name: 'Round counter', enabled: true, content: 'export {}', info: '',
  button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
};
const bodies: Readonly<Record<WorkshopEntryKind, unknown>> = { worldbook: entity, character: entity, regex, script };

const patch = [{ op: 'replace', path: '/description', value: 'Snow melts.' }] as const;
const packageTarget = { packageId: otherPackageId, entryId: packageEntryId };
const coreTarget = (kind: string) => ({ packageId: 'daoyuan.core', entryId: `daoyuan.${kind}.snow` });

type Target = Readonly<{ packageId: string; entryId: string }>;
const addition = <Type extends WorkshopEntryKind>(type: Type) => ({ type, operation: 'add' as const, content: bodies[type] });
const replacement = <Type extends WorkshopEntryKind>(type: Type, target: Target = packageTarget) => (
  { type, operation: 'replace' as const, target, patch }
);

const FORMS: readonly WorkshopEntryContentForm[] = ['released', 'draft', 'published'];

describe('entries of an entry-content version with operations', () => {
  it.each(FORMS.flatMap((form) => WORKSHOP_ENTRY_KINDS.map((kind) => [form, kind] as const)))(
    'admits a %s %s addition and replacement',
    (form, kind) => {
      const schema = workshopEntryUnion(4, form);
      expect(schema.parse(addition(kind))).toEqual(addition(kind));
      expect(schema.parse(replacement(kind))).toEqual(replacement(kind));
    },
  );

  it.each(['released', 'published'] as const)('requires at least one patch operation in the %s form', (form) => {
    expect(zodIssuesThrownBy(() => workshopEntryUnion(4, form).parse({ ...replacement('worldbook'), patch: [] })))
      .toContainEqual(zodIssue(['patch'], 'too_small'));
  });

  it('allows signed text edits on entities alone or alongside JSON edits', () => {
    const textPatch = { baseVersion: '5.6.0', baseHash: `sha256:${'a'.repeat(64)}`, diff: '@@ -0,0 +1 @@\n+Snow\n' };
    const entry = { type: 'worldbook', operation: 'replace', target: packageTarget, textPatch } as const;
    const schema = workshopEntryUnion(4, 'published');
    expect(schema.parse(entry)).toEqual(entry);
    expect(schema.safeParse({ ...entry, type: 'script', patch }).success).toBe(false);
    expect(schema.parse({ ...entry, patch })).toEqual({ ...entry, patch });
    expect(lowestWorkshopEntryContentVersion([replacement('regex'), entry])).toBe(4);
  });

  it('lets an unfinished Draft replacement hold an empty patch', () => {
    expect(workshopEntryUnion(4, 'draft').safeParse({ ...replacement('worldbook'), patch: [] }).success).toBe(true);
  });

  it('uses Manifest IDs for built-in DLC targets and Workshop IDs for external ones', () => {
    const schema = workshopEntryUnion(4, 'released');
    const { packageId, memberEntryIds } = builtinDlcDefinitions.find(dlc =>
      dlc.memberEntryIds.some(id => id.startsWith('daoyuan.worldbook.')))!;
    const target = { packageId, entryId: memberEntryIds.find(id => id.startsWith('daoyuan.worldbook.'))! };
    expect(schema.parse(replacement('worldbook', target))).toEqual(replacement('worldbook', target));
    expect(schema.safeParse(replacement('character', target)).success).toBe(false);
    expect(schema.safeParse(replacement('worldbook', { ...target, entryId: packageEntryId })).success).toBe(false);
    expect(schema.safeParse(replacement('worldbook', { ...target, packageId: otherPackageId })).success).toBe(false);
  });

  it.each(WORKSHOP_ENTRY_KINDS)('requires a daoyuan.core target of a %s replacement to name a built-in entry of its own type', (kind) => {
    const schema = workshopEntryUnion(4, 'released');
    expect(schema.safeParse(replacement(kind, coreTarget(kind))).success).toBe(true);
    const otherKind = kind === 'regex' ? 'worldbook' : 'regex';
    expect(zodIssuesThrownBy(() => schema.parse(replacement(kind, coreTarget(otherKind)))))
      .toContainEqual(zodIssue(['target', 'entryId'], 'custom'));
    // A historical card component ID names no entry kind.
    expect(schema.safeParse(replacement(kind, { packageId: 'daoyuan.core', entryId: 'daoyuan.realm.xuantian' })).success)
      .toBe(false);
  });

  it.each([
    ['a replacement with a body', { ...replacement('worldbook'), content: entity }],
    ['an addition with a target', { ...addition('worldbook'), target: packageTarget }],
    ['an addition with a patch', { ...addition('worldbook'), patch }],
    ['a replacement with an unknown key', { ...replacement('worldbook'), priority: 1 }],
    ['an entry without an operation', { type: 'worldbook', content: entity }],
    ['an unknown operation', { ...addition('worldbook'), operation: 'remove' }],
  ])('rejects %s', (_case, entry) => {
    expect(workshopEntryUnion(4, 'released').safeParse(entry).success).toBe(false);
  });

  it('keeps a carrier\'s addition fields off its replacements', () => {
    const schema = workshopEntryUnion(4, 'published', { defaultEnabled: z.boolean() }, { note: z.string() });
    expect(schema.safeParse({ ...addition('regex'), defaultEnabled: true }).success).toBe(true);
    expect(schema.safeParse(addition('regex')).success).toBe(false);
    expect(schema.safeParse({ ...replacement('regex'), note: 'n' }).success).toBe(true);
    expect(schema.safeParse({ ...replacement('regex'), note: 'n', defaultEnabled: true }).success).toBe(false);
    expect(schema.safeParse(replacement('regex')).success).toBe(false);
  });

  it.each([1, 2, 3] as const)('never admits an operation at entry-content %i', (version) => {
    const schema = workshopEntryUnion(version, 'released');
    expect(schema.safeParse({ type: 'worldbook', content: entity }).success).toBe(true);
    expect(schema.safeParse(addition('worldbook')).success).toBe(false);
    expect(schema.safeParse(replacement('worldbook')).success).toBe(false);
  });
});

describe('tagged entries', () => {
  it.each(FORMS)('keeps MVU routing optional and confined to EC 5 %s entities', (form) => {
    const schema = workshopTaggedEntryUnion(form);
    for (const type of ['worldbook', 'character'] as const) {
      const entry = { contentVersion: 5, ...addition(type), content: { ...entity, mvuScope: 'plot' } };
      expect(schema.parse(entry)).toEqual(entry);
      expect(schema.safeParse({ ...entry, contentVersion: 4 }).success).toBe(false);
      expect(schema.safeParse({ ...entry, content: { ...entity, mvuScope: 'other' } }).success).toBe(false);
      expect(schema.parse({ ...entry, content: entity })).toEqual({ ...entry, content: entity });
    }
    expect(schema.safeParse({
      contentVersion: 5, ...addition('regex'), content: { ...regex, mvuScope: 'plot' },
    }).success).toBe(false);
  });

  it('reads each entry by the operations of its own tag', () => {
    const schema = workshopTaggedEntryUnion('released');
    expect(schema.safeParse({ contentVersion: 4, ...replacement('regex') }).success).toBe(true);
    expect(schema.safeParse({ contentVersion: 4, ...addition('regex') }).success).toBe(true);
    expect(schema.safeParse({ contentVersion: 3, type: 'regex', content: regex }).success).toBe(true);
    expect(schema.safeParse({ contentVersion: 3, ...addition('regex') }).success).toBe(false);
    expect(schema.safeParse({ contentVersion: 4, type: 'regex', content: regex }).success).toBe(false);
  });

  it('stores a native body only under a body vocabulary, never with an operation', () => {
    const schema = workshopTaggedEntryBodyUnion('draft');
    for (const contentVersion of [1, 2, 3]) {
      expect(schema.safeParse({ contentVersion, type: 'regex', content: regex }).success).toBe(true);
    }
    expect(schema.safeParse({ contentVersion: 4, type: 'regex', content: regex }).success).toBe(false);
    expect(schema.safeParse({ contentVersion: 4, ...addition('regex') }).success).toBe(false);
    expect(schema.safeParse({ contentVersion: 3, ...addition('regex') }).success).toBe(false);
  });

  it.each([[1, 1], [2, 2], [3, 3], [4, 3], [5, 3]] as const)(
    'stores a body of entry-content %i under body vocabulary %i',
    (version, bodyVersion) => {
      // Stored Regex/script resources carry this tag in their hashed bytes.
      expect(workshopEntryBodyVersion(version)).toBe(bodyVersion);
    },
  );
});

describe('entry references', () => {
  const addMember = () => ({ path: z.string(), defaultEnabled: z.boolean() });
  const replaceMember = () => ({ path: z.string() });

  it('gives additions and replacements their own reference fields', () => {
    const schema = workshopEntryReferenceUnion(4, addMember, replaceMember);
    expect(schema.safeParse({ type: 'script', operation: 'add', path: 'p', defaultEnabled: true }).success).toBe(true);
    expect(schema.safeParse({ type: 'script', operation: 'replace', path: 'p' }).success).toBe(true);
    expect(schema.safeParse({ type: 'script', operation: 'replace', path: 'p', defaultEnabled: true }).success).toBe(false);
    expect(schema.safeParse({ type: 'script', path: 'p', defaultEnabled: true }).success).toBe(false);
  });

  it('names a replacement by its kind and operation alone without replacement fields', () => {
    const schema = workshopEntryReferenceUnion(4, addMember);
    expect(schema.safeParse({ type: 'regex', operation: 'replace' }).success).toBe(true);
    expect(schema.safeParse({ type: 'regex', operation: 'replace', path: 'p' }).success).toBe(false);
  });

  it.each([1, 2, 3] as const)('keeps entry-content %i references free of operations', (version) => {
    const schema = workshopEntryReferenceUnion(version, addMember, replaceMember);
    expect(schema.safeParse({ type: 'regex', path: 'p', defaultEnabled: true }).success).toBe(true);
    expect(schema.safeParse({ type: 'regex', operation: 'add', path: 'p', defaultEnabled: true }).success).toBe(false);
    expect(schema.safeParse({ type: 'regex', operation: 'replace', path: 'p' }).success).toBe(false);
  });
});

describe('reading and writing operations across versions', () => {
  it('reads an entry without an operation as an addition and keeps stated operations', () => {
    const entries = {
      historical: { type: 'regex', content: regex },
      added: addition('worldbook'),
      replaced: replacement('character'),
    };
    const before = structuredClone(entries);

    expect(withWorkshopEntryOperations(entries)).toEqual({
      historical: { type: 'regex', operation: 'add', content: regex },
      added: addition('worldbook'),
      replaced: replacement('character'),
    });
    expect(entries).toEqual(before);
  });

  it('reads older content at the current version with every entry an addition', () => {
    const current = atCurrentWorkshopEntryContentVersion({
      contentVersion: 1,
      entries: { historical: { type: 'regex', content: regex } },
      ordering: { worldbookOrder: [], regexOrder: ['historical'], styleOrder: [] },
    });

    expect(current).toEqual({
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: { historical: { type: 'regex', operation: 'add', content: regex } },
      ordering: { worldbookOrder: [], regexOrder: ['historical'], scriptOrder: [], styleOrder: [] },
    });
  });

  it('writes additions at a version without operations by omitting the field', () => {
    const entries: Readonly<Record<string, Readonly<{ type: string; operation?: 'add'; content: unknown }>>> = {
      added: addition('script'),
      historical: { type: 'regex', content: regex },
    };
    expect(lowerWorkshopEntryOperations(entries, 3)).toEqual({
      added: { type: 'script', content: script },
      historical: { type: 'regex', content: regex },
    });
    expect(lowerWorkshopEntryOperations(entries, 4)).toEqual(entries);
  });

  it('cannot write a replacement at a version without operations', () => {
    const entries = { added: addition('script'), replaced: replacement('regex') } as const;
    for (const version of [1, 2, 3] as const) {
      expect(lowerWorkshopEntryOperations(entries, version)).toBeNull();
    }
    expect(lowerWorkshopEntryOperations(entries, 4)).toEqual(entries);
  });

  const injected = { type: 'character', operation: 'add', content: { ...entity, injection: { beautyRankings: false } } } as const;
  const scoped = { ...injected, content: { ...injected.content, mvuScope: 'plot' } } as const;
  it.each([
    ['no entries', [], 1],
    ['a historical Worldbook entry', [{ type: 'worldbook', content: entity }], 1],
    ['a Worldbook addition', [addition('worldbook')], 1],
    ['a script addition', [addition('worldbook'), addition('script')], 2],
    ['an authored Character switch', [addition('script'), injected], 3],
    ['a replacement before other entries', [replacement('worldbook'), injected], 4],
    ['a replacement after an authored Character switch', [injected, addition('script'), replacement('regex')], 4],
    ['a replacement before a scoped Character', [replacement('worldbook'), scoped], 5],
    ['a replacement after a scoped Character', [scoped, replacement('worldbook')], 5],
  ] as const)('represents %s at the lowest version that holds them', (_case, entries, version) => {
    expect(lowestWorkshopEntryContentVersion(entries as never)).toBe(version);
  });
});

describe('replacement owners', () => {
  type Release = Parameters<typeof addWorkshopReplacementOwnerIssues>[0];
  const releaseSchema = z.custom<Release>().superRefine((release, context) => {
    addWorkshopReplacementOwnerIssues(release, context);
  });
  const release = (dependencies: Record<string, string>, entries: Release['entries']) => (
    { packageId, dependencies, entries }
  );

  it('accepts a replacement whose package depends directly on the target owner', () => {
    expect(releaseSchema.safeParse(release(
      { 'daoyuan.core': '^5.6.0', [otherPackageId]: '^1.0.0' },
      { core: replacement('worldbook', coreTarget('worldbook')), mod: replacement('character') },
    )).success).toBe(true);
  });

  it('requires a direct dependency on the target owner', () => {
    expect(zodIssuesThrownBy(() => releaseSchema.parse(release(
      { 'daoyuan.core': '^5.6.0' },
      { patched: replacement('character') },
    )))).toEqual([zodIssue(['entries', 'patched', 'target', 'packageId'], 'custom')]);
  });

  it('rejects a replacement of the package\'s own entry', () => {
    expect(zodIssuesThrownBy(() => releaseSchema.parse(release(
      { [packageId]: '^1.0.0' },
      { patched: replacement('character', { packageId, entryId: packageEntryId }) },
    )))).toEqual([zodIssue(['entries', 'patched', 'target', 'packageId'], 'custom')]);
  });

  it('asks nothing of additions', () => {
    expect(releaseSchema.safeParse(release({}, { added: addition('worldbook'), historical: { type: 'regex' } as never }))
      .success).toBe(true);
  });
});

describe('patch images', () => {
  const sourceImage = (id: string) => ({ assetId: id, theme: 'Winter', tags: ['outdoor'] });
  const publishedImage = { url, theme: 'Summer', tags: [] };
  const authored: WorkshopEntryPatchOperation[] = [
    { op: 'add', path: '/images/-', value: sourceImage(assetId) },
    { op: 'replace', path: '/images', value: [sourceImage(secondAssetId), publishedImage] },
    { op: 'replace', path: '', value: { ...entity, images: [sourceImage(thirdAssetId)] } },
    { op: 'replace', path: '/images/0/theme', value: 'Spring' },
    { op: 'test', path: '/worldbook/extensions', value: { assetId } },
    { op: 'remove', path: '/images/1' },
    { op: 'move', from: '/images/0', path: '/images/2' },
  ];
  const resolve = (image: Readonly<Record<string, unknown>>) => {
    if (typeof image.assetId !== 'string') return image as never;
    const { assetId: id, ...rest } = image;
    return { url: `https://workshop-public.example/${id}.webp`, ...rest } as never;
  };

  it('maps every image a value holds, wherever the operation points', () => {
    const before = structuredClone(authored);
    expect(mapWorkshopEntryPatchImages(authored, resolve)).toEqual([
      { op: 'add', path: '/images/-', value: { url: `https://workshop-public.example/${assetId}.webp`, theme: 'Winter', tags: ['outdoor'] } },
      { op: 'replace', path: '/images', value: [
        { url: `https://workshop-public.example/${secondAssetId}.webp`, theme: 'Winter', tags: ['outdoor'] },
        publishedImage,
      ] },
      { op: 'replace', path: '', value: { ...entity, images: [
        { url: `https://workshop-public.example/${thirdAssetId}.webp`, theme: 'Winter', tags: ['outdoor'] },
      ] } },
      { op: 'replace', path: '/images/0/theme', value: 'Spring' },
      { op: 'test', path: '/worldbook/extensions', value: { assetId } },
      { op: 'remove', path: '/images/1' },
      { op: 'move', from: '/images/0', path: '/images/2' },
    ]);
    expect(authored).toEqual(before);
  });

  it('removes deleted assets from field, image and list operations without touching other references', () => {
    const retained = sourceImage(secondAssetId);
    expect(mapWorkshopEntryPatchImages([
      { op: 'replace', path: '/images/0/assetId', value: assetId },
      { op: 'add', path: '/images/-', value: sourceImage(assetId) },
      { op: 'replace', path: '/images', value: [retained, sourceImage(assetId)] },
    ], image => image.assetId === assetId ? undefined : image))
      .toEqual([{ op: 'replace', path: '/images', value: [retained] }]);
  });

  it('lists the declaring package\'s assets a patch names, in document order', () => {
    expect(workshopEntryPatchAssetIds(authored)).toEqual([assetId, secondAssetId, thirdAssetId]);
    expect(workshopEntryPatchAssetIds(patch as never)).toEqual([]);
  });

  it('lets an authored result name a package asset or a published image, and a published result only the latter', () => {
    const withImages = (images: unknown[]) => ({ ...entity, images });
    const authoredSchema = workshopPatchedEntryContentSchema('character', 'authored');
    const publishedSchema = workshopPatchedEntryContentSchema('character', 'published');

    expect(authoredSchema.safeParse(withImages([sourceImage(assetId), publishedImage])).success).toBe(true);
    expect(publishedSchema.safeParse(withImages([publishedImage])).success).toBe(true);
    expect(publishedSchema.safeParse(withImages([sourceImage(assetId)])).success).toBe(false);
    expect(authoredSchema.safeParse({ ...withImages([]), injection: { automaticEncounters: false } }).success).toBe(true);
    expect(authoredSchema.safeParse({ ...withImages([]), unknown: true }).success).toBe(false);
  });

  it.each(['regex', 'script'] as const)('checks a patched %s against its published body', (kind) => {
    for (const form of ['authored', 'published'] as const) {
      const schema = workshopPatchedEntryContentSchema(kind, form);
      expect(schema.safeParse(bodies[kind]).success).toBe(true);
      expect(schema.safeParse(entity).success).toBe(false);
    }
  });
});
