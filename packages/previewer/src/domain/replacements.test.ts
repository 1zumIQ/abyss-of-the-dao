import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { projectWorkshopDymodWorldbookObservableV2 } from '@daoyuan/rules/tavern-projection';
import { describe, expect, it } from 'vitest';

import { staticDirectoryEntries } from './directory-injection';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { workshopTextBody, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { createTestTextPatch, createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  workshopCharacterPoolSlotPatch,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  analyzeLocalPreviewReplacements,
  canRepairInjectionEntry,
  compareLocalPreviewReplacements,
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
    definitions: new Map(Object.keys(originals).map(id => [id, { kind: 'regex' as const }])),
    original: (entryId) => originals[entryId] ?? null,
    history: new Map(),
  };
}

function analyze(releases: readonly LocalPreviewReplacementRelease[], coreSource = core()) {
  return analyzeLocalPreviewReplacements({ core: coreSource, releases });
}

it('only needs historical evidence when the resolved body changes', () => {
  const provider = release(MOD_A, {
    [PATCH_ID]: { type: 'character', operation: 'replace', target, textPatch: createTestTextPatch('0.9.0') },
  });
  const source = (last: string) => owner({
    ...character, worldbook: { ...character.worldbook, content: `Ascension\nSurvive three trials.\n${last}\n` },
  });
  expect(only(analyze([source('Gain five years of life.'), provider]))).toMatchObject({
    status: 'merged', ownerVersion: '1.0.0',
    content: { worldbook: { content: 'Awakening\nSurvive three trials.\nGain five years of life.\n' } },
  });
  expect(only(analyze([source('Unrelated update.'), provider]))).toMatchObject({
    status: 'invalid-patch', failures: [{ failure: { reason: 'text-base-mismatch', baseVersion: '0.9.0' } }],
  });
});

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
      version: CORE_VERSION, definitions: new Map([[to.entryId, { kind: 'script' }]]), original: () => original,
      history: new Map(),
    };
    const change = (id: string, path: string, value: string) =>
      patch(id, [{ op: 'replace', path, value }], { to, type: 'script' });
    const result = only(analyze([change(MOD_B, '/info', 'Updated'), change(MOD_A, '/content', 'const x = 1;')], card));
    expect(result.content).toEqual({ ...original, info: 'Updated', content: 'const x = 1;' });
    expect(only(analyze([change(MOD_A, '/name', 'Other')], card)).status).toBe('invalid-patch');
  });

  describe('merging selected releases', () => {
    it('blocks a keyword trigger whose last key is removed by another provider', () => {
      const original = owner({ ...character, worldbook: { ...character.worldbook, enabled: true, constant: true } });
      const trigger = patch(MOD_A, [{ op: 'replace', path: '/worldbook/constant', value: false }]);
      const clear = patch(MOD_B, [{ op: 'replace', path: '/worldbook/keys', value: [] }]);
      expect(only(analyze([original, trigger, clear]))).toMatchObject({
        status: 'invalid-result', invalidPointers: ['/worldbook/keys'],
      });
    });

    it('keeps the same contributions across selection order, reimport and provider removal', () => {
      const description = patch(MOD_A, [{ op: 'replace', path: '/worldbook/content', value: 'Revised description.' }]);
      const winter = patch(MOD_B, [{ op: 'add', path: '/images/-', value: image('winter') }]);
      const autumn = patch(MOD_C, [{ op: 'add', path: '/images/-', value: image('autumn') }]);
      const result = only(analyze([owner(), description, winter, autumn]));
      expect(result).toMatchObject({
        target, kind: 'character', ownerVersion: '1.0.0', status: 'merged',
        declarations: [declaration(MOD_A), declaration(MOD_B), declaration(MOD_C)],
        content: {
          worldbook: { content: 'Revised description.' },
          images: [image('spring'), image('summer'), image('winter'), image('autumn')],
        },
      });
      expect(only(analyze([autumn, winter, description, owner()]))).toEqual(result);
      expect(only(analyze([owner(), description, autumn])).content).toMatchObject({
        images: [image('spring'), image('summer'), image('autumn')],
      });
    });

    it('blocks two different descriptions at their pointer and names both providers', () => {
      const result = only(analyze([
        owner(),
        patch(MOD_A, [{ op: 'replace', path: '/worldbook/content', value: 'First.' }], { version: '1.2.0' }),
        patch(MOD_B, [{ op: 'replace', path: '/worldbook/content', value: 'Second.' }], { entryId: OTHER_PATCH_ID }),
      ]));

      expect(result).toMatchObject({
        status: 'conflict',
        content: null,
        conflicts: [{
          pointer: '/worldbook/content',
          contributors: [declaration(MOD_A, PATCH_ID, '1.2.0'), declaration(MOD_B, OTHER_PATCH_ID)],
        }],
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
      expect(result.content).toMatchObject({ worldbook: { keys: ['Lin', 'First', 'Second'] } });
    });
  });

  it.each([1, 2] as const)('allows a patch to configure injection on a v%i character', contentVersion => {
    const original = owner();
    const result = analyze([
      { ...original, document: { ...original.document, contentVersion } },
      patch(MOD_A, [{ op: 'add', path: '/injection', value: { automaticEncounters: false } }]),
    ]);
    expect(only(result)).toMatchObject({ status: 'merged', content: { injection: { automaticEncounters: false } } });
  });

  it('keeps the owner’s MVU scope when a patch edits only the body', () => {
    const source = owner({ ...character, mvuScope: 'plot' });
    const result = analyze([
      { ...source, document: { ...source.document, contentVersion: 5 } },
      patch(MOD_A, [{ op: 'replace', path: '/worldbook/content', value: 'Updated story.' }]),
    ]);
    expect(only(result)).toMatchObject({
      status: 'merged', content: { mvuScope: 'plot', worldbook: { content: 'Updated story.' } },
    });
  });

  it('blocks a patch that redirects an existing character to another model', () => {
    const result = analyze([owner(), patch(MOD_A, [{ op: 'add', path: '/mvuScope', value: 'update' }])]);
    expect(only(result)).toMatchObject({ status: 'invalid-patch', failures: [{ failure: { reason: 'identity-changed' } }] });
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
        content: null,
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
        content: null,
        invalidPointers: ['/maxDepth'],
      });
    });

    it('blocks every change to a built-in entry whose published original is unavailable', () => {
      const analysis = analyze([
        patch(MOD_A, [{ op: 'replace', path: '/replaceString', value: 'x' }], { to: builtinTarget, type: 'regex' }),
      ], core({ [BUILTIN_REGEX_ID]: null }));
      expect(only(analysis)).toMatchObject({ status: 'original-unavailable', content: null });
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

    /** The 5.7.0 card and one of its directories, as the capture holds it. */
    async function directoryCard(uid: number, capture: (title: string, body: string) => { sourceName: string; content: string } | undefined) {
      const version = '5.7.0';
      const snapshot = await loadPublishedCardCoreSnapshot(version);
      const { entryId, sourceBinding } = snapshot.card.entries.find(({ sourceBinding }) =>
        sourceBinding.sourceType === 'worldbook' && sourceBinding.sourceId === uid)!;
      const source = await readRegisteredCardSourceFile(version);
      const record = deriveRegisteredCardSourceOriginals(snapshot, source).original(entryId);
      if (record?.status !== 'available') throw new Error('Missing directory original');
      const original = workshopTextBody(record.content)!;
      const captured = capture(sourceBinding.sourceName, original);
      const card: LocalPreviewCoreReplacementSource = {
        ...core({ [entryId]: record.content }),
        version,
        definitions: new Map([[entryId, { kind: 'worldbook', sourceBinding }]]),
        staticDirectories: staticDirectoryEntries(snapshot.card),
        observed: () => captured && ({
          sourceName: captured.sourceName,
          observable: projectWorkshopDymodWorldbookObservableV2({
            ...workshopPatchedEntryContentSchema('worldbook', 'published').parse(record.content).worldbook, content: captured.content,
          }),
        }),
      };
      return { card, original, to: { packageId: CORE, entryId } };
    }

    it.each([true, false])('only suggests restoring a directory when the patch repairs its rows (valid=%s)', async valid => {
      const { card, original, to } = await directoryCard(36, sourceName => ({ sourceName, content: 'Local notes' }));
      const provider = patch(MOD_A, [{
        op: 'replace', path: '/worldbook/content', value: valid ? original + '\nAdded row' : 'Missing anchors',
      }], { to, type: 'worldbook' });
      const installed = analyze([provider], card);
      const proposed = analyzeLocalPreviewReplacements({
        core: card, installed, releases: [release(POOL, {}, {}, card.version), provider],
      });
      const issue = proposed.issues.find(item => item.kind === 'character-pool' && item.entryId === to.entryId);
      if (issue?.kind !== 'character-pool' || issue.reason !== 'directory') throw new Error('Expected a directory issue');
      expect(canRepairInjectionEntry({
        proposed, comparisons: compareLocalPreviewReplacements(installed, proposed),
        observed: new Map([[localPreviewReplacementTargetKey(to), 'modified']]),
        restores: new Set(), restorable: new Set(),
      }, issue)).toBe(valid);
    });

    it.each([24, 36, 5])('validates the reconciled directory for UID %i', async uid => {
      const { card, original, to } = await directoryCard(uid, sourceName => ({ sourceName, content: 'Missing directory anchors' }));
      const directoryPatch = (value: string) => patch(MOD_A, [
        { op: 'replace', path: '/worldbook/content', value },
      ], { to, type: 'worldbook' });
      const valid = directoryPatch(original + '\nExtra row');
      const broken = directoryPatch('Missing directory anchors');
      const issue = expect.objectContaining({ kind: 'character-pool', reason: 'directory', entryId: to.entryId });
      const check = (previous: LocalPreviewReplacementRelease, keep: boolean, restore = false) => {
        const installed = analyze([previous], card);
        expect(only(installed).status).toBe('merged');
        return analyzeLocalPreviewReplacements({
          core: card, installed, releases: [release(POOL, {}, {}, card.version), ...(keep ? [previous] : [])],
          restores: new Set(restore ? [localPreviewReplacementTargetKey(to)] : []),
        }).issues;
      };
      expect(check(broken, false)).not.toContainEqual(issue);
      expect(check(valid, true)).toContainEqual(issue);
      expect(check(valid, true, true)).not.toContainEqual(issue);
    });

    it.each([
      { name: 'a changed title', title: 'Renamed\nLocal note', issue: { reason: 'directory-binding', observedTitle: 'Renamed' } },
      { name: 'a removed entry', title: null, issue: { reason: 'directory-binding', observedTitle: null } },
      { name: 'a removed row', edit: (body: string) => body.split('\n').filter((_, index) => index !== 8).join('\n'),
        issue: { reason: 'directory', rows: [{ name: '小D', lines: [] }] } },
      { name: 'an edited description', edit: (body: string) => body.replace('深海鲸鱼族公主', 'Local') },
    ])('names the directory and the reason after $name', async ({ title, edit, issue }) => {
      const { card, original, to } = await directoryCard(36, (sourceName, body) => title === null ? undefined : {
        sourceName: title ?? sourceName, content: edit?.(body) ?? body,
      });
      if (edit) expect(edit(original)).not.toBe(original);
      const { issues } = analyzeLocalPreviewReplacements({ core: card, releases: [release(POOL, {}, {}, card.version)] });
      expect(issues.filter(item => item.kind === 'character-pool' && item.entryId === to.entryId)).toEqual(issue ? [{
        kind: 'character-pool', entryId: to.entryId, coreVersion: '5.7.0',
        source: { title: '玄天界关键人物', uid: 36 }, ...issue,
      }] : []);
    });

    it('leaves a directory two extensions patch differently to their conflict', async () => {
      const { card, original, to } = await directoryCard(36, (sourceName, content) => ({ sourceName, content }));
      const edit = (id: string, line: string) => patch(id, [
        { op: 'replace', path: '/worldbook/content', value: original + line },
      ], { to, type: 'worldbook' });
      const analysis = analyze([release(POOL, {}, {}, card.version), edit(MOD_A, '\nA'), edit(MOD_B, '\nB')], card);
      expect(only(analysis).status).toBe('conflict');
      expect(analysis.issues.map(issue => issue.kind === 'character-pool' && issue.entryId)).not.toContain(to.entryId);
    });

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
        expect(slot.content).toEqual({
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
        kind: 'character-pool', reason: 'template', entryId: members[3]!.sourceEntryId, coreVersion: CORE_VERSION,
      }]);
    });

    it('rejects a DLC with no patches, no pinned card or a different version even with valid templates', () => {
      expect(analyze([poolRelease(() => null)], poolCore()).issues.map(issue => issue.reason))
        .toEqual(members.map(() => 'missing'));
      const pool = poolRelease();
      expect(analyzeLocalPreviewReplacements({ core: null, releases: [pool] }).issues)
        .toContainEqual(expect.objectContaining({ reason: 'version' }));
      expect(analyze([{ ...pool, version: '9.9.9' }], poolCore()).issues)
        .toContainEqual(expect.objectContaining({ reason: 'version' }));
    });

    it('blocks a slot the DLC leaves unpatched', () => {
      const analysis = analyze([poolRelease((index) => (
        index === 7 ? null : workshopCharacterPoolSlotPatch(CORE_VERSION, index)
      ))], poolCore());
      expect(analysis.issues).toEqual([{
        kind: 'character-pool', reason: 'missing', entryId: members[7]!.sourceEntryId, coreVersion: CORE_VERSION,
      }]);
    });

    it('does not let another provider silently fill an omitted DLC slot', () => {
      const slot = members[0]!.sourceEntryId;
      const other = patch(MOD_A, workshopCharacterPoolSlotPatch(CORE_VERSION, 0), {
        to: { packageId: CORE, entryId: slot }, type: 'regex',
      });
      const pool = poolRelease(index => index === 0 ? null : workshopCharacterPoolSlotPatch(CORE_VERSION, index));
      expect(analyze([pool, other], poolCore()).issues).toEqual([{
        kind: 'character-pool', reason: 'missing', entryId: slot, coreVersion: CORE_VERSION,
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
    const owners = new Map([[OWNER, owner()]]);
    expect(localPreviewReplacementOriginal({ core: core(), owners, target })).toEqual(character);
    expect(localPreviewReplacementOriginal({ core: core(), owners, target: builtinTarget })).toEqual(regex);
    expect(localPreviewReplacementOriginal({ core: null, owners, target: builtinTarget })).toBeNull();
    expect(localPreviewReplacementOriginal({
      core: core(), owners: new Map(), target,
    })).toBeNull();
  });

});
