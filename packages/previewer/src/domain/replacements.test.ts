import { describe, expect, it } from 'vitest';

import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  workshopCharacterPoolSlotPatch,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  analyzeLocalPreviewReplacements,
  EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  localPreviewReplacementEffectiveDefaults,
  localPreviewReplacementOriginal,
  localPreviewReplacementTargetKey,
  type LocalPreviewCoreReplacementSource,
  type LocalPreviewReplacementRelease,
} from './replacements';

const CORE = 'daoyuan.core';
const CORE_VERSION = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions[0]!;
const OWNER = 'dlc:daoyuan.characters';
const MOD_A = 'dlc:daoyuan.mod_a';
const MOD_B = 'dlc:daoyuan.mod_b';
const MOD_C = 'dlc:daoyuan.mod_c';
const POOL = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const CHARACTER_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459252';
const PATCH_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459260';
const OTHER_PATCH_ID = 'entry_019ac375-2a81-7c02-9019-7ed13a459261';
const BUILTIN_REGEX_ID = 'daoyuan.regex.status_bar';
const target = { packageId: OWNER, entryId: CHARACTER_ID };
const builtinTarget = { packageId: CORE, entryId: BUILTIN_REGEX_ID };

type Operation = Readonly<Record<string, unknown>>;

const image = (name: string) => ({ url: `https://images.example/${name}.png`, theme: name, tags: [] });

const character = {
  displayName: 'Lin',
  worldbook: { ...createDymodTestWorldbook(), comment: 'Lin', keys: ['Lin'] },
  images: [image('spring'), image('summer')],
};

const regex = {
  id: '01890d57-02d8-4cc1-98a1-123456789abc',
  scriptName: 'Status bar',
  disabled: true,
  runOnEdit: false,
  findRegex: 'STATUS',
  trimStrings: [],
  replaceString: '',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: true,
  promptOnly: false,
};

function document(
  entries: Readonly<Record<string, unknown>>,
  dependencies: Readonly<Record<string, string>> = { [CORE]: `^${CORE_VERSION}`, [OWNER]: '^1.0.0' },
): ReleaseDocument {
  return { contentVersion: 4, dependencies, conflicts: {}, entries } as unknown as ReleaseDocument;
}

function release(
  packageId: string,
  entries: Readonly<Record<string, unknown>>,
  dependencies?: Readonly<Record<string, string>>,
  version = '1.0.0',
): LocalPreviewReplacementRelease {
  return { packageId, version, document: document(entries, dependencies) };
}

const owner = (content: unknown = character) => release(OWNER, {
  [CHARACTER_ID]: { type: 'character', operation: 'add', defaultEnabled: true, content },
}, { [CORE]: `^${CORE_VERSION}` });

function patch(
  packageId: string,
  operations: readonly Operation[],
  options: Readonly<{ entryId?: string; to?: typeof target; type?: string; version?: string }> = {},
): LocalPreviewReplacementRelease {
  return release(packageId, {
    [options.entryId ?? PATCH_ID]: {
      type: options.type ?? 'character',
      operation: 'replace',
      target: options.to ?? target,
      patch: operations,
    },
  }, undefined, options.version);
}

function core(
  originals: Readonly<Record<string, WorkshopEntryPatchJson | null>> = { [BUILTIN_REGEX_ID]: regex },
): LocalPreviewCoreReplacementSource {
  return {
    version: CORE_VERSION,
    entries: Object.keys(originals).map((entryId) => ({ entryId, kind: 'regex' as const })),
    original: (entryId) => originals[entryId] ?? null,
  };
}

function analyze(releases: readonly LocalPreviewReplacementRelease[], coreSource = core()) {
  return analyzeLocalPreviewReplacements({ core: coreSource, releases });
}

function only(analysis: ReturnType<typeof analyze>) {
  expect(analysis.targets).toHaveLength(1);
  return analysis.targets[0]!;
}

const declaration = (packageId: string, entryId = PATCH_ID, version = '1.0.0') => ({ packageId, version, entryId });

describe('local preview in-place replacement analysis', () => {
  it('is the shared empty analysis when no selected release replaces anything', () => {
    expect(analyze([owner()])).toBe(EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1);
  });

  it('merges code and metadata on a built-in script while protecting its name', () => {
    const to = { packageId: CORE, entryId: 'daoyuan.script.wiki' };
    const original = { name: 'Wiki', enabled: false, content: 'const x = 0;\r\n', info: '', data: {},
      button: { enabled: false, buttons: [] }, export_with: { data: true, button: true } };
    const card: LocalPreviewCoreReplacementSource = {
      version: CORE_VERSION, entries: [{ entryId: to.entryId, kind: 'script' }], original: () => original,
    };
    const change = (id: string, path: string, value: string) =>
      patch(id, [{ op: 'replace', path, value }], { to, type: 'script' });
    const result = only(analyze([change(MOD_B, '/info', 'Updated'), change(MOD_A, '/content', 'const x = 1;')], card));
    expect(result.expected).toEqual({ ...original, info: 'Updated', content: 'const x = 1;' });
    expect(only(analyze([change(MOD_A, '/name', 'Other')], card)).status).toBe('invalid-patch');
  });

  describe('the merge table', () => {
    it('blocks a keyword trigger whose last key is removed by another provider', () => {
      const original = owner({ ...character, worldbook: { ...character.worldbook, enabled: true, constant: true } });
      const trigger = patch(MOD_A, [{ op: 'replace', path: '/worldbook/constant', value: false }]);
      const clear = patch(MOD_B, [{ op: 'replace', path: '/worldbook/keys', value: [] }]);
      expect(only(analyze([original, trigger, clear]))).toMatchObject({
        status: 'invalid-result', invalidPointers: ['/worldbook/keys'],
      });
    });

    it('keeps a revised description and two appended outfits in load order', () => {
      const result = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'replace', path: '/worldbook/content', value: 'Revised description.' }]),
        patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('winter') }]),
        patch(MOD_C, [{ op: 'add', path: '/images/-', value: image('autumn') }]),
      ]));

      expect(result).toMatchObject({
        target,
        kind: 'character',
        ownerVersion: '1.0.0',
        status: 'merged',
        declarations: [declaration(MOD_A), declaration(MOD_B), declaration(MOD_C)],
      });
      expect(result.expected).toEqual({
        ...character,
        worldbook: { ...character.worldbook, content: 'Revised description.' },
        images: [image('spring'), image('summer'), image('winter'), image('autumn')],
      });
      expect(result.changes).toEqual(expect.arrayContaining([
        { pointer: '/worldbook/content', contributors: [declaration(MOD_A)] },
      ]));
    });

    it('applies the same value from two providers once, so either alone keeps it', () => {
      const setConstant = [{ op: 'replace', path: '/worldbook/constant', value: true }];
      const both = only(analyze([owner(), patch(MOD_A, setConstant), patch(MOD_B, setConstant)]));
      expect(both.status).toBe('merged');
      expect(both.changes).toEqual([{
        pointer: '/worldbook/constant',
        contributors: [declaration(MOD_A), declaration(MOD_B)],
      }]);
      for (const remaining of [MOD_A, MOD_B]) {
        expect(only(analyze([owner(), patch(remaining, setConstant)])).expected).toEqual(both.expected);
      }
    });

    it('blocks two different descriptions at their pointer and names both providers', () => {
      const result = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'replace', path: '/worldbook/content', value: 'First.' }], { version: '1.2.0' }),
        patch(MOD_B, [{ op: 'replace', path: '/worldbook/content', value: 'Second.' }], { entryId: OTHER_PATCH_ID }),
      ]));

      expect(result).toMatchObject({
        status: 'conflict',
        expected: null,
        conflicts: [{
          pointer: '/worldbook/content',
          contributors: [declaration(MOD_A, PATCH_ID, '1.2.0'), declaration(MOD_B, OTHER_PATCH_ID)],
        }],
      });
    });

    it('reports a removed image beside an edit of another index as incompatible arrays at /images', () => {
      const result = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'remove', path: '/images/0' }]),
        patch(MOD_B, [{ op: 'replace', path: '/images/1/theme', value: 'Late summer' }]),
      ]));

      expect(result.status).toBe('conflict');
      expect(result.conflicts).toEqual([{
        pointer: '/images',
        contributors: [declaration(MOD_A), declaration(MOD_B)],
      }]);
    });

    it('merges objects by member, including members a whole-object replacement left unchanged', () => {
      const result = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'replace', path: '/worldbook/extensions/depth', value: 2 }]),
        patch(MOD_B, [{
          op: 'replace',
          path: '/worldbook/extensions',
          value: { ...character.worldbook.extensions, probability: 50 },
        }]),
      ]));

      expect(result.status).toBe('merged');
      expect(result.expected).toMatchObject({
        worldbook: { extensions: { depth: 2, probability: 50 } },
      });
    });

    it('appends keys in load order and keeps a dependency first', () => {
      const dependent = release(MOD_A, {
        [PATCH_ID]: {
          type: 'character', operation: 'replace', target,
          patch: [{ op: 'add', path: '/worldbook/keys/-', value: 'Second' }],
        },
      }, { [OWNER]: '^1.0.0', [MOD_B]: '^1.0.0' });
      const result = only(analyze([
        dependent,
        patch(MOD_B, [{ op: 'add', path: '/worldbook/keys/-', value: 'First' }]),
        owner(),
      ]));
      expect(result.declarations.map(({ packageId }) => packageId)).toEqual([MOD_B, MOD_A]);
      expect(result.expected).toMatchObject({ worldbook: { keys: ['Lin', 'First', 'Second'] } });
    });
  });

  it.each([1, 2] as const)('allows a patch to configure injection on a v%i character', contentVersion => {
    const original = owner();
    const result = analyze([
      { ...original, document: { ...original.document, contentVersion } },
      patch(MOD_A, [{ op: 'add', path: '/injection', value: { automaticEncounters: false } }]),
    ]);
    expect(only(result)).toMatchObject({ status: 'merged', expected: { injection: { automaticEncounters: false } } });
  });

  it('derives identical content from the same releases in any selection order', () => {
    const releases = [
      owner(),
      patch(MOD_A, [{ op: 'add', path: '/images/-', value: image('winter') }]),
      patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('autumn') }]),
      patch(MOD_C, [{ op: 'replace', path: '/worldbook/content', value: 'Revised.' }]),
    ];
    const canonical = analyze(releases);
    for (const permutation of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]]) {
      expect(analyze(permutation.map((index) => releases[index]!))).toEqual(canonical);
    }
  });

  it('never duplicates a reapplied image', () => {
    const winter = patch(MOD_A, [{ op: 'add', path: '/images/-', value: image('winter') }]);
    const sameWinter = patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('winter') }]);
    const first = only(analyze([owner(), winter]));
    // A second import recomputes from the published original and the complete provider set.
    expect(only(analyze([owner(), winter]))).toEqual(first);
    expect(first.expected).toMatchObject({ images: [image('spring'), image('summer'), image('winter')] });
    // Identical resulting arrays contribute once.
    const both = only(analyze([owner(), winter, sameWinter]));
    expect(both.expected).toEqual(first.expected);
    expect(both.changes).toEqual([{ pointer: '/images', contributors: [declaration(MOD_A), declaration(MOD_B)] }]);
    // Removing one provider keeps the other's image.
    expect(only(analyze([owner(), sameWinter])).expected).toEqual(first.expected);
  });

  describe('failures that block before any host mutation', () => {
    it('names a patch that cannot be evaluated on its own', () => {
      const failed = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'test', path: '/worldbook/content', value: 'Something else.' }]),
        patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('winter') }]),
      ]));
      expect(failed).toMatchObject({
        status: 'invalid-patch',
        expected: null,
        failures: [{ declaration: declaration(MOD_A), failure: { reason: 'operation-failed', operationIndex: 0 } }],
      });

      const renamed = only(analyze([owner(), patch(MOD_A, [{ op: 'replace', path: '/displayName', value: 'Mei' }])]));
      expect(renamed).toMatchObject({
        status: 'invalid-patch',
        failures: [{ declaration: declaration(MOD_A), failure: { reason: 'identity-changed' } }],
      });
    });

    it('distinguishes valid patches whose combination is invalid', () => {
      const result = only(analyze([
        patch(MOD_A, [{ op: 'replace', path: '/minDepth', value: 5 }], { to: builtinTarget, type: 'regex' }),
        patch(MOD_B, [{ op: 'replace', path: '/maxDepth', value: 2 }], { to: builtinTarget, type: 'regex' }),
      ]));
      expect(result).toMatchObject({
        target: builtinTarget,
        ownerVersion: CORE_VERSION,
        status: 'invalid-result',
        expected: null,
        invalidPointers: ['/maxDepth'],
      });
    });

    it('blocks every change to a built-in entry whose published original is unavailable', () => {
      const analysis = analyze([
        patch(MOD_A, [{ op: 'replace', path: '/replaceString', value: 'x' }], { to: builtinTarget, type: 'regex' }),
      ], core({ [BUILTIN_REGEX_ID]: null }));
      expect(only(analysis)).toMatchObject({ status: 'original-unavailable', original: null, expected: null });
    });

    it.each([
      ['owner-dependency-missing', patch(MOD_A, [{ op: 'remove', path: '/images/0' }]).document, undefined],
      ['target-missing', undefined, { packageId: OWNER, entryId: 'entry_019ac375-2a81-7c02-9019-7ed13a459299' }],
      ['target-is-replacement', undefined, { packageId: MOD_B, entryId: PATCH_ID }],
    ] as const)('reports %s against the exact selected owner', (reason, ownDocument, to) => {
      const declaring = ownDocument === undefined
        ? release(MOD_A, {
            [PATCH_ID]: {
              type: 'character', operation: 'replace', target: to, patch: [{ op: 'remove', path: '/images/0' }],
            },
          }, { [OWNER]: '^1.0.0', [MOD_B]: '^1.0.0' })
        : { packageId: MOD_A, version: '1.0.0', document: { ...ownDocument, dependencies: { [CORE]: '^5.0.0' } } };
      const analysis = analyze([owner(), declaring, patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('x') }])]);

      expect(analysis.issues).toContainEqual({
        kind: 'target',
        reason,
        declaration: declaration(MOD_A),
        target: to ?? target,
        ownerVersion: '1.0.0',
      });
    });

    it('reports a target of another kind', () => {
      const analysis = analyze([
        owner(),
        patch(MOD_A, [{ op: 'replace', path: '/replaceString', value: 'x' }], { type: 'regex' }),
      ]);
      expect(analysis.targets).toEqual([]);
      expect(analysis.issues).toEqual([expect.objectContaining({ reason: 'target-kind-mismatch' })]);
    });
  });

  describe('the official character-pool DLC', () => {
    const members = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;
    const slotOriginal = (index: number) => ({
      ...regex,
      id: `01890d57-02d8-4cc1-98a1-${String(index + 1).padStart(12, '0')}`,
      scriptName: `Pool ${index + 1}`,
      findRegex: `[${members[index]!.slot}]`,
      replaceString: `legacy-${index}`,
    });
    const poolCore = () => core(Object.fromEntries(members.map(({ sourceEntryId }, index) => (
      [sourceEntryId, slotOriginal(index)]
    ))));
    const poolRelease = (patchFor: (index: number) => readonly Operation[] | null = (index) => (
      workshopCharacterPoolSlotPatch(CORE_VERSION, index)
    )) => release(POOL, Object.fromEntries(members.flatMap(({ sourceEntryId }, index) => {
      const operations = patchFor(index);
      return operations === null ? [] : [[
        `entry_019ac375-2a81-7c02-9019-7ed13a4592${String(70 + index)}`,
        { type: 'regex', operation: 'replace', target: { packageId: CORE, entryId: sourceEntryId }, patch: operations },
      ]];
    })), { [CORE]: CORE_VERSION }, CORE_VERSION);

    it('patches all eight slots in place with zero physical additions', () => {
      const pool = poolRelease();
      expect(Object.values(pool.document.entries).every(({ operation }) => operation === 'replace')).toBe(true);
      const analysis = analyze([pool], poolCore());

      expect(analysis.issues).toEqual([]);
      expect(analysis.targets.map(({ target: slot, status }) => ({ slot: slot.entryId, status })))
        .toEqual(members.map(({ sourceEntryId }) => ({ slot: sourceEntryId, status: 'merged' }))
          .sort((left, right) => (left.slot < right.slot ? -1 : 1)));
      for (const [index, { sourceEntryId }] of members.entries()) {
        const slot = analysis.targets.find(({ target: { entryId } }) => entryId === sourceEntryId)!;
        // Host ID, name, position and switch stay; only the two template fields change.
        expect(slot.expected).toEqual({
          ...slotOriginal(index),
          findRegex: workshopCharacterPoolSlotPatch(CORE_VERSION, index)[0].value,
          replaceString: workshopCharacterPoolSlotPatch(CORE_VERSION, index)[1].value,
        });
      }
    });

    it('blocks a merged slot that is not the runtime template of the exact core', () => {
      const analysis = analyze([poolRelease((index) => (
        index === 3 ? workshopCharacterPoolSlotPatch('9.9.9', index) : workshopCharacterPoolSlotPatch(CORE_VERSION, index)
      ))], poolCore());
      expect(analysis.targets.every(({ status }) => status === 'merged')).toBe(true);
      expect(analysis.issues).toEqual([{
        kind: 'character-pool-slot', entryId: members[3]!.sourceEntryId, coreVersion: CORE_VERSION,
      }]);
    });

    it('rejects a DLC with no patches, no pinned card or a different version even with valid templates', () => {
      expect(analyze([poolRelease(() => null)], poolCore()).issues.map(issue => issue.kind))
        .toEqual(members.map(() => 'character-pool-slot'));
      const pool = poolRelease();
      expect(analyzeLocalPreviewReplacements({ core: null, releases: [pool] }).issues)
        .toContainEqual(expect.objectContaining({ kind: 'character-pool-slot' }));
      expect(analyze([{ ...pool, version: '9.9.9' }], poolCore()).issues)
        .toContainEqual(expect.objectContaining({ kind: 'character-pool-slot' }));
    });

    it('blocks a slot the DLC leaves unpatched', () => {
      const analysis = analyze([poolRelease((index) => (
        index === 7 ? null : workshopCharacterPoolSlotPatch(CORE_VERSION, index)
      ))], poolCore());
      expect(analysis.issues).toEqual([{
        kind: 'character-pool-slot', entryId: members[7]!.sourceEntryId, coreVersion: CORE_VERSION,
      }]);
    });

    it('does not let another provider silently fill an omitted DLC slot', () => {
      const slot = members[0]!.sourceEntryId;
      const other = patch(MOD_A, workshopCharacterPoolSlotPatch(CORE_VERSION, 0), {
        to: { packageId: CORE, entryId: slot }, type: 'regex',
      });
      const pool = poolRelease(index => index === 0 ? null : workshopCharacterPoolSlotPatch(CORE_VERSION, index));
      expect(analyze([pool, other], poolCore()).issues).toEqual([{
        kind: 'character-pool-slot', entryId: slot, coreVersion: CORE_VERSION,
      }]);
    });

    it('lets another patch to a slot merge by the ordinary rules', () => {
      const cosmetic = patch(MOD_A, [{ op: 'replace', path: '/trimStrings', value: ['  '] }], {
        to: { packageId: CORE, entryId: members[0]!.sourceEntryId }, type: 'regex',
      });
      const analysis = analyze([poolRelease(), {
        ...cosmetic,
        document: { ...cosmetic.document, dependencies: { [CORE]: `^${CORE_VERSION}`, [POOL]: `^${CORE_VERSION}` } },
      }], poolCore());
      expect(analysis.issues).toEqual([]);
      expect(analysis.targets.find(({ target: { entryId } }) => entryId === members[0]!.sourceEntryId))
        .toMatchObject({ status: 'merged', declarations: [expect.objectContaining({ packageId: POOL }), declaration(MOD_A)] });
    });
  });

  it('reports the effective default each patch gives an entry', () => {
    const analysis = analyze([
      owner(),
      patch(MOD_A, [{ op: 'replace', path: '/disabled', value: false }], { to: builtinTarget, type: 'regex' }),
      patch(MOD_B, [{ op: 'replace', path: '/worldbook/content', value: 'Revised.' }]),
    ]);
    expect(localPreviewReplacementEffectiveDefaults(analysis)).toEqual(new Map([
      [localPreviewReplacementTargetKey(builtinTarget), true],
    ]));
  });

  it('reads the exact published original of a target from its owner', () => {
    const owners = new Map([[OWNER, owner().document.entries]]);
    expect(localPreviewReplacementOriginal({ core: core(), owners, target })).toEqual(character);
    expect(localPreviewReplacementOriginal({ core: core(), owners, target: builtinTarget })).toEqual(regex);
    expect(localPreviewReplacementOriginal({ core: null, owners, target: builtinTarget })).toBeNull();
    expect(localPreviewReplacementOriginal({
      core: core(), owners: new Map(), target,
    })).toBeNull();
  });

  it('orders the core first, then dependencies before dependents, whatever the input order', () => {
    const dependent = release(MOD_A, patch(MOD_A, [], { to: builtinTarget, type: 'regex' }).document.entries, { [CORE]: '^5.0.0', [MOD_B]: '^1.0.0' });
    const dependency = release(MOD_B, {}, { [CORE]: '^5.0.0' });
    expect(analyze([dependent, dependency]).loadOrder).toEqual([CORE, MOD_B, MOD_A]);
    expect(analyze([dependency, dependent]).loadOrder).toEqual([CORE, MOD_B, MOD_A]);
  });
});
