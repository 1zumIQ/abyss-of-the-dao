import { describe, expect, it } from 'vitest';

import { workshopPublishedEntrySchemaAt } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  evaluateWorkshopEntryPatch,
  sameReplacementIdentity,
  generateWorkshopEntryPatch,
  createWorkshopEntryPatchMerger,
  workshopEntryPatchSchema,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from './index';

const characterSchema = workshopPublishedEntrySchemaAt(4, 'character');
const regexSchema = workshopPublishedEntrySchemaAt(4, 'regex');
const characterIdentity = workshopEntryIdentityPointers('character');
const regexIdentity = workshopEntryIdentityPointers('regex');

function image(name: string) {
  return { url: `https://cdn.example.test/${name}.webp`, theme: name, tags: ['outdoor'] };
}

function character(): WorkshopEntryPatchJson {
  return {
    displayName: 'Lin',
    worldbook: { ...createDymodTestWorldbook(), comment: 'Lin', keys: ['Lin'] },
    images: [image('Spring')],
  } as WorkshopEntryPatchJson;
}

const regex: WorkshopEntryPatchJson = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: 'Random encounter',
  disabled: false,
  runOnEdit: false,
  findRegex: '/\\[RANDOM_NPC\\]/',
  trimStrings: [],
  replaceString: '{{random::A::B}}',
  placement: [5],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: true,
};

function declaration(
  packageName: string,
  loadOrder: number,
  patch: readonly WorkshopEntryPatchOperation[],
  entry = '1',
) {
  return {
    packageId: `mod:pub_v1_0123456789abcdef0123456789abcdef.${packageName}`,
    version: '1.0.0',
    entryId: `entry_019ac375-2a81-7c02-9019-7ed13a45925${entry}`,
    loadOrder,
    patch,
  };
}

function mergeCharacter(declarations: readonly WorkshopEntryPatchDeclaration[]) {
  return createWorkshopEntryPatchMerger({
    identityPointers: characterIdentity,
    original: character(),
    contentSchema: characterSchema,
  })(declarations);
}

const description = declaration('lore', 1, [
  { op: 'replace', path: '/worldbook/content', value: 'A revised description.' },
]);
const winter = declaration('winter', 2, [{ op: 'add', path: '/images/-', value: image('Winter') }]);
const summer = declaration('summer', 3, [{ op: 'add', path: '/images/-', value: image('Summer') }]);

describe('replacement identity', () => {
  it('matches a captured replacement only for the same owner and ordered provider releases', () => {
    const first = { packageId: 'mod:art', version: '1.0.0', entryId: 'first' };
    const second = { packageId: 'mod:story', version: '2.0.0', entryId: 'second' };
    const recorded = {
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.lore' }, kind: 'worldbook', ownerVersion: '5.6.0',
      declarations: [first, second],
    } as const;
    const resolved = { ...recorded, declarations: [first, second].map((ref, loadOrder) => ({ ...ref, loadOrder, patch: [] })) };
    expect(sameReplacementIdentity(recorded, resolved)).toBe(true);
    expect(sameReplacementIdentity(recorded, { ...resolved, declarations: [second, first] })).toBe(false);
    expect(sameReplacementIdentity(recorded, { ...resolved, declarations: [first, { ...second, version: '2.1.0' }] })).toBe(false);
    expect(sameReplacementIdentity(recorded, { ...resolved, ownerVersion: '5.7.0' })).toBe(false);
    expect(sameReplacementIdentity(recorded, { ...resolved, kind: 'character' })).toBe(false);
  });
});

describe('workshop entry patch schema', () => {
  it('admits the six RFC 6902 operations with their exact members', () => {
    expect(workshopEntryPatchSchema.safeParse([
      { op: 'add', path: '/images/-', value: image('Winter') },
      { op: 'remove', path: '/images/0' },
      { op: 'replace', path: '/worldbook/content', value: 'text' },
      { op: 'move', from: '/images/0', path: '/images/1' },
      { op: 'copy', from: '/images/0', path: '/images/-' },
      { op: 'test', path: '/worldbook/enabled', value: true },
    ]).success).toBe(true);
  });

  it.each([
    ['an empty patch', []],
    ['an unknown operation', [{ op: 'merge', path: '/a', value: 1 }]],
    ['an extra member', [{ op: 'remove', path: '/a', value: 1 }]],
    ['a missing value', [{ op: 'add', path: '/a' }]],
    ['a pointer without its leading slash', [{ op: 'remove', path: 'a' }]],
    ['an invalid pointer escape', [{ op: 'remove', path: '/a~2' }]],
    ['a prototype member', [{ op: 'add', path: '/__proto__/polluted', value: true }]],
    ['a non-JSON value', [{ op: 'add', path: '/a', value: Number.NaN }]],
  ])('rejects %s', (_name, patch) => {
    expect(workshopEntryPatchSchema.safeParse(patch).success).toBe(false);
  });
});

describe('evaluating one patch', () => {
  it('applies operations in document order without mutating the original or the patch', () => {
    const original = character();
    const patch: WorkshopEntryPatchOperation[] = [
      { op: 'test', path: '/worldbook/enabled', value: true },
      { op: 'add', path: '/images/-', value: image('Winter') },
      { op: 'copy', from: '/images/1/theme', path: '/worldbook/keys/-' },
      { op: 'test', path: '/worldbook/keys/1', value: 'Winter' },
      { op: 'replace', path: '/images/1/tags/0', value: 'snow' },
    ];
    const frozenPatch = structuredClone(patch);
    const result = evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity, original, patch, contentSchema: characterSchema,
    });
    expect(result).toMatchObject({
      ok: true,
      content: { images: [image('Spring'), { ...image('Winter'), tags: ['snow'] }], worldbook: { keys: ['Lin', 'Winter'] } },
    });
    expect(original).toEqual(character());
    expect(patch).toEqual(frozenPatch);
  });

  it('rejects the whole patch when a test fails, naming the operation', () => {
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity,
      original: character(),
      patch: [
        { op: 'replace', path: '/worldbook/content', value: 'changed' },
        { op: 'test', path: '/worldbook/enabled', value: false },
      ],
      contentSchema: characterSchema,
    })).toEqual({
      ok: false,
      failure: {
        reason: 'operation-failed',
        operationIndex: 1,
        pointer: '/worldbook/enabled',
        message: 'A test operation did not match its target',
      },
    });
  });

  it('names the operation on a location the target lacks', () => {
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity,
      original: character(),
      patch: [{ op: 'replace', path: '/worldbook/content', value: 'Edited.' }, { op: 'remove', path: '/images/4' }],
      contentSchema: characterSchema,
    })).toMatchObject({ ok: false, failure: { reason: 'operation-failed', operationIndex: 1, pointer: '/images/4' } });
  });

  it('stops a small patch of copies that double the entry', () => {
    const patch = Array.from({ length: 512 }, (_, index): WorkshopEntryPatchOperation => (
      { op: 'copy', from: '/worldbook', path: `/worldbook/copy${index}` }
    ));
    expect(workshopEntryPatchSchema.safeParse(patch).success).toBe(true);
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity, original: character(), patch, contentSchema: characterSchema,
    })).toMatchObject({
      ok: false, failure: { reason: 'operation-failed', message: expect.stringContaining('duplicate too much') },
    });
  });

  it('moves small items past a large one as often as a patch has operations', () => {
    const large = { ...image('Large'), tags: Array.from({ length: 2_000 }, (_, index) => `tag ${index}`) };
    const original = { ...(character() as object), images: [large, image('Spring')] } as WorkshopEntryPatchJson;
    const patch = Array.from({ length: WORKSHOP_ENTRY_PATCH_LIMITS.operations }, (): WorkshopEntryPatchOperation => (
      { op: 'move', from: '/images/1', path: '/images/0' }
    ));
    expect(workshopEntryPatchSchema.safeParse(patch).success).toBe(true);
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity, original, patch, contentSchema: characterSchema,
    })).toEqual({ ok: true, content: original });
  });

  it.each([
    ['a direct edit', [{ op: 'replace', path: '/worldbook/comment', value: 'Renamed' }]],
    ['a parent path', [{
      op: 'replace',
      path: '/worldbook',
      value: { ...createDymodTestWorldbook(), comment: 'Renamed', keys: ['Lin'] },
    }]],
    ['a root replacement', [{
      op: 'replace',
      path: '',
      value: { ...(character() as object), displayName: 'Other' },
    }]],
    ['a move', [
      { op: 'move', from: '/worldbook/content', path: '/worldbook/comment' },
      { op: 'add', path: '/worldbook/content', value: 'restored' },
    ]],
  ] as const)('protects identifying names against %s', (_name, patch) => {
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity,
      original: character(),
      patch: patch as unknown as WorkshopEntryPatchOperation[],
      contentSchema: characterSchema,
    })).toMatchObject({ ok: false, failure: { reason: 'identity-changed' } });
  });

  it('protects the Regex host ID and script name while its behavior stays editable', () => {
    const evaluate = (patch: WorkshopEntryPatchOperation[]) => evaluateWorkshopEntryPatch({
      identityPointers: regexIdentity, original: regex, patch, contentSchema: regexSchema,
    });
    expect(evaluate([{ op: 'replace', path: '/scriptName', value: 'Other' }]))
      .toMatchObject({ ok: false, failure: { reason: 'identity-changed', issues: [{ pointer: '/scriptName' }] } });
    expect(evaluate([{ op: 'replace', path: '/id', value: '650e8400-e29b-41d4-a716-446655440000' }]))
      .toMatchObject({ ok: false, failure: { reason: 'identity-changed', issues: [{ pointer: '/id' }] } });
    expect(evaluate([
      { op: 'replace', path: '/findRegex', value: '/\\[RANDOM_NPC\\]/g' },
      { op: 'replace', path: '/disabled', value: true },
    ])).toMatchObject({ ok: true, content: { findRegex: '/\\[RANDOM_NPC\\]/g', disabled: true } });
  });

  it('rejects a result that is not valid content of the target kind', () => {
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity,
      original: character(),
      patch: [{ op: 'replace', path: '/worldbook/insertion_order', value: 'first' }],
      contentSchema: characterSchema,
    })).toMatchObject({
      ok: false,
      failure: { reason: 'content-invalid', issues: [{ pointer: '/worldbook/insertion_order' }] },
    });
  });
});

describe('merging the patches of one target', () => {
  it('keeps a revised description and both appended outfits in load order', () => {
    const merged = mergeCharacter([summer, description, winter]);
    expect(merged).toMatchObject({
      status: 'merged',
      content: {
        worldbook: { content: 'A revised description.' },
        images: [image('Spring'), image('Winter'), image('Summer')],
      },
    });
    if (merged.status !== 'merged') return;
    expect(merged.contributors.map(({ packageId }) => packageId.split('.').at(-1)))
      .toEqual(['lore', 'winter', 'summer']);
    expect(merged.changes).toEqual([
      { pointer: '/worldbook/content', contributors: [expect.objectContaining({ packageId: description.packageId })] },
      {
        pointer: '/images',
        contributors: [
          expect.objectContaining({ packageId: winter.packageId }),
          expect.objectContaining({ packageId: summer.packageId }),
        ],
      },
    ]);
  });

  it('derives identical content whatever order the same declarations arrive in', () => {
    const forward = mergeCharacter([description, winter, summer]);
    const backward = mergeCharacter([summer, winter, description]);
    expect(backward).toEqual(forward);
  });

  it('orders appends of one package by binary entry ID', () => {
    const first = declaration('art', 2, [{ op: 'add', path: '/images/-', value: image('B') }], '2');
    const second = declaration('art', 2, [{ op: 'add', path: '/images/-', value: image('A') }], '1');
    expect(mergeCharacter([first, second])).toMatchObject({
      status: 'merged',
      content: { images: [image('Spring'), image('A'), image('B')] },
    });
  });

  it('applies an identical value once and keeps every contributor', () => {
    const one = declaration('one', 1, [{ op: 'replace', path: '/worldbook/constant', value: true }]);
    const two = declaration('two', 2, [{ op: 'replace', path: '/worldbook/constant', value: true }]);
    const merged = mergeCharacter([one, two]);
    expect(merged).toMatchObject({ status: 'merged', content: { worldbook: { constant: true } } });
    if (merged.status !== 'merged') return;
    expect(merged.changes).toEqual([{
      pointer: '/worldbook/constant',
      contributors: [
        expect.objectContaining({ packageId: one.packageId }),
        expect.objectContaining({ packageId: two.packageId }),
      ],
    }]);
    // Removing either provider leaves the value in effect.
    expect(mergeCharacter([two])).toMatchObject({ status: 'merged', content: { worldbook: { constant: true } } });
  });

  it('keeps each distinct suffix in load order and credits all providers of a repeated suffix', () => {
    const duplicate = declaration('copy', 5, winter.patch);
    expect(mergeCharacter([duplicate, summer, winter])).toMatchObject({
      status: 'merged',
      content: { images: [image('Spring'), image('Winter'), image('Summer')] },
      changes: [{
        pointer: '/images',
        contributors: [winter, summer, duplicate].map(({ packageId }) => ({ packageId })),
      }],
    });
  });

  it('blocks two different descriptions at the field, naming both providers', () => {
    const other = declaration('other', 2, [
      { op: 'replace', path: '/worldbook/content', value: 'Another description.' },
    ]);
    expect(mergeCharacter([description, other])).toEqual({
      status: 'conflict',
      conflicts: [{
        pointer: '/worldbook/content',
        contributors: [
          { packageId: description.packageId, version: '1.0.0', entryId: description.entryId },
          { packageId: other.packageId, version: '1.0.0', entryId: other.entryId },
        ],
      }],
    });
  });

  it('reports incompatible array results at the array when one provider removes an element', () => {
    const base = { ...(character() as object), images: [image('Spring'), image('Autumn')] } as WorkshopEntryPatchJson;
    const removal = declaration('trim', 1, [{ op: 'remove', path: '/images/0' }]);
    const edit = declaration('retag', 2, [{ op: 'replace', path: '/images/1/theme', value: 'Fall' }]);
    expect(createWorkshopEntryPatchMerger({
      identityPointers: characterIdentity, original: base, contentSchema: characterSchema,
    })([removal, edit])).toMatchObject({ status: 'conflict', conflicts: [{ pointer: '/images' }] });
  });

  it('does not treat a shared target or an overlapping authored path as a conflict', () => {
    const whole = declaration('whole', 1, [{
      op: 'replace',
      path: '/worldbook',
      value: { ...createDymodTestWorldbook(), comment: 'Lin', keys: ['Lin'], constant: true },
    }]);
    const leaf = declaration('leaf', 2, [{ op: 'replace', path: '/worldbook/insertion_order', value: 7 }]);
    expect(mergeCharacter([whole, leaf])).toMatchObject({
      status: 'merged',
      content: { worldbook: { constant: true, insertion_order: 7 } },
    });
  });

  it('merges independent additions to an object the original lacks', () => {
    const rankings = declaration('rank', 1, [{ op: 'add', path: '/injection', value: { beautyRankings: false } }]);
    const encounters = declaration('meet', 2, [
      { op: 'add', path: '/injection', value: { automaticEncounters: false } },
    ]);
    expect(mergeCharacter([rankings, encounters])).toMatchObject({
      status: 'merged',
      content: { injection: { beautyRankings: false, automaticEncounters: false } },
    });
  });

  it('conflicts a deletion with a different edit to the deleted value', () => {
    const base = { ...(character() as object), injection: { beautyRankings: false } } as WorkshopEntryPatchJson;
    const removal = declaration('drop', 1, [{ op: 'remove', path: '/injection' }]);
    const edit = declaration('flip', 2, [{ op: 'replace', path: '/injection/beautyRankings', value: true }]);
    const merge = createWorkshopEntryPatchMerger({
      identityPointers: characterIdentity, original: base, contentSchema: characterSchema,
    });
    expect(merge([removal, edit])).toMatchObject({ status: 'conflict', conflicts: [{ pointer: '/injection' }] });
    expect(merge([removal, declaration('drop2', 2, removal.patch)])).toMatchObject({ status: 'merged' });
  });

  it('distinguishes an invalid individual patch from a conflict between valid ones', () => {
    const broken = declaration('broken', 1, [{ op: 'test', path: '/worldbook/enabled', value: false }]);
    expect(mergeCharacter([broken, winter])).toEqual({
      status: 'invalid-patch',
      failures: [{
        declaration: { packageId: broken.packageId, version: '1.0.0', entryId: broken.entryId },
        failure: expect.objectContaining({ reason: 'operation-failed', operationIndex: 0 }),
      }],
    });
  });

  it('rejects valid patches whose combination is not valid content', () => {
    const minimum = declaration('min', 1, [{ op: 'replace', path: '/minDepth', value: 4 }]);
    const maximum = declaration('max', 2, [{ op: 'replace', path: '/maxDepth', value: 2 }]);
    const merged = createWorkshopEntryPatchMerger({
      identityPointers: regexIdentity, original: regex, contentSchema: regexSchema,
    })([minimum, maximum]);
    expect(merged).toMatchObject({ status: 'invalid-result', issues: [{ pointer: '/maxDepth' }] });
    if (merged.status !== 'invalid-result') return;
    expect(merged.contributors).toHaveLength(2);
  });

  it('returns the original content when no declaration changes it', () => {
    const noop = declaration('noop', 1, [{ op: 'test', path: '/worldbook/enabled', value: true }]);
    expect(mergeCharacter([noop])).toMatchObject({ status: 'merged', content: character(), changes: [] });
    expect(mergeCharacter([])).toMatchObject({ status: 'merged', content: character(), contributors: [] });
  });

  it('recomputes from the remaining providers when one is removed', () => {
    expect(mergeCharacter([winter, summer])).toMatchObject({
      content: { images: [image('Spring'), image('Winter'), image('Summer')] },
    });
    expect(mergeCharacter([summer])).toMatchObject({
      content: { images: [image('Spring'), image('Summer')] },
    });
    expect(mergeCharacter([])).toMatchObject({ content: { images: [image('Spring')] } });
  });
});

describe('generating a patch from an edit', () => {
  it('appends to appendable arrays at their end and compares everything else', () => {
    const edited = structuredClone(character()) as {
      worldbook: { content: string; keys: string[] };
      images: unknown[];
    };
    edited.worldbook.content = 'Edited.';
    edited.worldbook.keys.push('Lin Mei');
    edited.images.push(image('Winter'));
    const patch = generateWorkshopEntryPatch(character(), edited as unknown as WorkshopEntryPatchJson);
    expect(patch).toEqual([
      { op: 'replace', path: '/worldbook/content', value: 'Edited.' },
      { op: 'add', path: '/images/-', value: image('Winter') },
      { op: 'add', path: '/worldbook/keys/-', value: 'Lin Mei' },
    ]);
    expect(workshopEntryPatchSchema.safeParse(patch).success).toBe(true);
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity, original: character(), patch, contentSchema: characterSchema,
    })).toEqual({ ok: true, content: edited });
  });

  it('edits both keyword lists up to their content limit, by append and item by item', () => {
    const words = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix} ${index}`);
    const withWords = (keys: string[], secondary_keys: string[]) => {
      const entry = character() as { worldbook: object };
      return { ...entry, worldbook: { ...entry.worldbook, content: 'Edited.', keys, secondary_keys } } as WorkshopEntryPatchJson;
    };
    const evaluate = (original: WorkshopEntryPatchJson, edited: WorkshopEntryPatchJson) => {
      const patch = generateWorkshopEntryPatch(original, edited);
      expect(workshopEntryPatchSchema.safeParse(patch).success).toBe(true);
      return { patch, evaluation: evaluateWorkshopEntryPatch({
        identityPointers: characterIdentity, original, patch, contentSchema: characterSchema,
      }) };
    };
    const limit = WORKSHOP_CONTENT_LIMITS.keywords;
    const appended = withWords(['Lin', ...words('key', limit - 1)], words('second', limit));
    const { patch, evaluation } = evaluate(character(), appended);
    expect(patch.filter(({ op, path }) => op === 'add' && path.endsWith('/-'))).toHaveLength(2 * limit - 1);
    expect(evaluation).toEqual({ ok: true, content: appended });

    const rewritten = withWords(words('other', limit), words('another', limit));
    expect(evaluate(appended, rewritten).evaluation).toEqual({ ok: true, content: rewritten });
  });

  it('keeps an appended item an append when the owner later publishes a longer array', () => {
    const edited = structuredClone(character()) as { images: unknown[] };
    edited.images.push(image('Winter'));
    const patch = generateWorkshopEntryPatch(character(), edited as unknown as WorkshopEntryPatchJson);
    const upgraded = {
      ...(character() as object),
      images: [image('Spring'), image('Autumn')],
    } as WorkshopEntryPatchJson;
    expect(evaluateWorkshopEntryPatch({
      identityPointers: characterIdentity, original: upgraded, patch, contentSchema: characterSchema,
    })).toMatchObject({ ok: true, content: { images: [image('Spring'), image('Autumn'), image('Winter')] } });
  });

  it('generates nothing for an unchanged entry and an index edit for a reordered array', () => {
    expect(generateWorkshopEntryPatch(character(), character())).toEqual([]);
    const edited = { ...(character() as object), images: [] } as WorkshopEntryPatchJson;
    expect(generateWorkshopEntryPatch(character(), edited)).toEqual([{ op: 'remove', path: '/images/0' }]);
  });
});
