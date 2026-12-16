import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import {
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  createValidTrustedCatalog,
  createValidValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { describe, expect, it } from 'vitest';

import { packageLocator, relationLocator } from '../findings';
import { createWorkshopReplacementOriginals, type WorkshopValidationRuleInput } from '../replacements';
import { characterPoolDlcDependencyRule } from './character-pool-dlc-dependency';
import { relationsGraphRule } from './relations';

const { dlcPackageId, componentIds } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const ownerId = `mod:pub_v1_${'b'.repeat(32)}.characters`;
const ownerCharacterId = 'entry_01890d57-02d8-7cc1-98a1-1234567890c1';
const ownerCharacter = { packageId: ownerId, entryId: ownerCharacterId };
const [firstId, secondId] = [
  'entry_01890d57-02d8-7cc1-98a1-1234567890d1',
  'entry_01890d57-02d8-7cc1-98a1-1234567890d2',
] as const;

type Draft = ReturnType<typeof createValidValidationDraft>;
type Injection = Readonly<{ beautyRankings?: boolean; automaticEncounters?: boolean }>;

function fixtureWorldbook() {
  const entry = createValidValidationDraft().entries[validationTestIds.entryId];
  if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new TypeError('Expected worldbook fixture');
  return entry.content;
}

function characterContent(index: number, enabled: boolean, injection?: Injection) {
  const content = fixtureWorldbook();
  return {
    ...content,
    displayName: `角色${index}`,
    worldbook: { ...content.worldbook, id: index, keys: [`角色${index}`], enabled },
    ...(injection === undefined ? {} : { injection }),
  };
}

function draftWithCharacters(enabledStates: readonly boolean[] = [true], injection?: Injection): Draft {
  const draft = createValidValidationDraft();
  draft.entries = Object.fromEntries(enabledStates.map((enabled, index) => [
    `entry_01890d57-02d8-7cc1-98a1-${index.toString().padStart(12, '0')}`,
    { type: 'character' as const, operation: 'add' as const, content: characterContent(index, enabled, injection) },
  ]));
  draft.ordering.worldbookOrder = Object.keys(draft.entries);
  return draft;
}

function release(version: string, dependencies: Readonly<Record<string, string>>, entries: readonly object[] = []) {
  return {
    contentVersion: 4,
    availability: 'available',
    version,
    artifactSha256: 'a'.repeat(64),
    blobIds: [],
    dependencies,
    conflicts: {},
    entries,
  };
}

/** The fixture card, the official DLC for core 5.2.0 and a Mod whose Character a release may patch. */
function dlcCatalog(extraPackages: readonly object[] = []): TrustedCatalogSnapshotDataV2 {
  const base = createValidTrustedCatalog();
  return trustedCatalogSnapshotDataSchemaV2.parse({
    ...base,
    packages: [{
      id: dlcPackageId,
      type: 'dlc',
      availability: 'available',
      releases: [release('5.2.0', { 'daoyuan.core': '5.2.0' }, WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map((member, index) => ({
        entryId: `entry_01890d57-02d8-7cc1-98a1-${(0xe00 + index).toString(16).padStart(12, '0')}`,
        kind: 'regex',
        operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: member.sourceEntryId },
      })))],
    }, {
      id: ownerId,
      type: 'mod',
      availability: 'available',
      releases: [release('1.0.0', { 'daoyuan.core': '^5.2.0' }, [
        { entryId: ownerCharacterId, kind: 'character', operation: 'add', defaultEnabled: true },
      ])],
    }, ...extraPackages],
  });
}

function snapshotOf(draft: Draft, catalog = dlcCatalog()) {
  return createValidValidationSnapshot({ draft: materializedAuthoringDraftDataSchema.parse(draft), catalog });
}

const required = [expect.objectContaining({
  code: 'character_pool_dlc_dependency_required',
  locator: packageLocator('/dependencies'),
  relatedLocators: [],
})];

describe('character-pool DLC dependency rule', () => {
  describe('added Characters', () => {
    it.each([
      { enabled: [true] },
      { enabled: [true, true] },
      { enabled: [false, true, false] },
    ])('reports one repair location for enabled character states $enabled', async ({ enabled }) => {
      expect(await characterPoolDlcDependencyRule.evaluate(snapshotOf(draftWithCharacters(enabled)))).toEqual(required);
    });

    it.each([
      [{ beautyRankings: false, automaticEncounters: false }, 0],
      [{ beautyRankings: false }, 1],
      [{ automaticEncounters: false }, 1],
      [{ beautyRankings: true, automaticEncounters: false }, 1],
      [{}, 1],
    ] as const)('requires the DLC only for a Character in an active pool (%j)', async (injection, count) => {
      const findings = await characterPoolDlcDependencyRule.evaluate(snapshotOf(draftWithCharacters([true], injection)));
      expect(findings).toHaveLength(count);
    });

    it('allows ordinary Worldbook and Regex entries and disabled Characters without the DLC', async () => {
      const draft = createValidValidationDraft();
      const regexId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
      draft.entries[regexId] = {
        type: 'regex',
        operation: 'add',
        content: {
          id: '01890d57-02d8-4cc1-98a1-123456789ac2',
          scriptName: '替换文本',
          disabled: false,
          runOnEdit: false,
          findRegex: 'snow',
          replaceString: '雪',
          trimStrings: [],
          placement: [2],
          substituteRegex: 2,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      };
      draft.ordering.regexOrder = [regexId];

      expect(await characterPoolDlcDependencyRule.evaluate(snapshotOf(draft))).toEqual([]);
      expect(await characterPoolDlcDependencyRule.evaluate(snapshotOf(draftWithCharacters([false, false])))).toEqual([]);
    });
  });

  it.each(['5.2.0', '^5.2.0', '>=5.0.0 <6.0.0'])('accepts a direct dependency on the DLC at %s', async (range) => {
    const draft = draftWithCharacters();
    draft.dependencies = { [dlcPackageId]: range };
    const snapshot = snapshotOf(draft);

    expect(await characterPoolDlcDependencyRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
  });

  it('exempts the DLC itself', async () => {
    const snapshot = snapshotOf(draftWithCharacters());
    expect(await characterPoolDlcDependencyRule.evaluate({ ...snapshot, packageId: dlcPackageId, packageType: 'dlc' }))
      .toEqual([]);
  });

  it.each([
    ['the core alone', { 'daoyuan.core': '^5.2.0' }, {}],
    ['the retired injection component', { [componentIds.workshop]: '^5.2.0' }, {}],
    ['the legacy injection component', { [componentIds.legacy]: '^5.2.0' }, {}],
    ['a conflict with the DLC', { 'daoyuan.core': '^5.2.0' }, { [dlcPackageId]: '*' }],
  ])('does not accept %s as a substitute', async (_, dependencies, conflicts) => {
    const draft = draftWithCharacters();
    draft.dependencies = dependencies;
    draft.conflicts = conflicts;

    expect(await characterPoolDlcDependencyRule.evaluate(snapshotOf(draft))).toEqual(required);
  });

  it('requires a direct dependency even when the DLC resolves transitively', async () => {
    const parentId = 'dlc:daoyuan.characters';
    const draft = draftWithCharacters();
    draft.dependencies = { [parentId]: '1.0.0' };
    const catalog = dlcCatalog([{
      id: parentId,
      type: 'dlc',
      availability: 'available',
      releases: [release('1.0.0', { [dlcPackageId]: '^5.2.0' }, [
        { entryId: firstId, kind: 'worldbook', operation: 'add', defaultEnabled: true },
      ])],
    }]);
    const snapshot = snapshotOf(draft, catalog);

    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
    expect(await characterPoolDlcDependencyRule.evaluate(snapshot)).toEqual(required);
  });

  it.each([
    ['not-semver', 'relation_range_invalid'],
    ['^5.2.0-beta.1', 'relation_prerelease_forbidden'],
    ['^99.0.0', 'dependency_graph_unresolvable'],
  ])('leaves invalid or unavailable range %s to the relation graph', async (range, code) => {
    const draft = draftWithCharacters();
    draft.dependencies = { [dlcPackageId]: range };
    const snapshot = snapshotOf(draft);

    expect(await characterPoolDlcDependencyRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([expect.objectContaining({ code })]);
  });

  describe('replacements', () => {
    function replacementInput(
      original: Readonly<{ enabled: boolean; injection?: Injection }>,
      patches: Readonly<Record<string, readonly object[]>>,
      dependencies: Readonly<Record<string, string>> = { 'daoyuan.core': '^5.2.0', [ownerId]: '^1.0.0' },
    ): WorkshopValidationRuleInput {
      const draft = createValidValidationDraft();
      draft.dependencies = dependencies;
      const snapshot = snapshotOf({
        ...draft,
        entries: {
          ...draft.entries,
          ...Object.fromEntries(Object.entries(patches).map(([entryId, patch]) => [entryId, {
            type: 'character', operation: 'replace', target: ownerCharacter, patch,
          }])),
        },
      } as Draft);
      return {
        ...snapshot,
        replacementOriginals: createWorkshopReplacementOriginals([[
          { target: ownerCharacter, ownerVersion: '1.0.0' },
          { kind: 'character', ownerVersion: '1.0.0', content: characterContent(7, original.enabled, original.injection) },
        ]]),
      };
    }
    const off = { beautyRankings: false, automaticEncounters: false };

    it.each([
      ['enables a pool', { enabled: true, injection: off }, [{ op: 'replace', path: '/injection/beautyRankings', value: true }]],
      ['removes the pool switches', { enabled: true, injection: off }, [{ op: 'remove', path: '/injection' }]],
      ['enables a Character with no switches', { enabled: false }, [{ op: 'replace', path: '/worldbook/enabled', value: true }]],
    ])('requires the DLC for a patch that %s', async (_, original, patch) => {
      expect(await characterPoolDlcDependencyRule.evaluate(replacementInput(original, { [firstId]: patch })))
        .toEqual(required);
    });

    it.each([
      ['a cosmetic patch of a participating Character', { enabled: true }, [{ op: 'replace', path: '/worldbook/content', value: 'Lin smiles.' }]],
      ['a patch that leaves participation off', { enabled: true, injection: off }, [{ op: 'replace', path: '/worldbook/content', value: 'Lin smiles.' }]],
      ['a patch that turns participation off', { enabled: true }, [{ op: 'add', path: '/injection', value: off }]],
      ['a patch that disables the Character', { enabled: true }, [{ op: 'replace', path: '/worldbook/enabled', value: false }]],
    ])('adds no requirement for %s', async (_, original, patch) => {
      expect(await characterPoolDlcDependencyRule.evaluate(replacementInput(original, { [firstId]: patch })))
        .toEqual([]);
    });

    it('requires the DLC when replacements turn participation on only together', async () => {
      const input = replacementInput({ enabled: false, injection: off }, {
        [firstId]: [{ op: 'replace', path: '/worldbook/enabled', value: true }],
        [secondId]: [{ op: 'replace', path: '/injection/automaticEncounters', value: true }],
      });

      expect(await characterPoolDlcDependencyRule.evaluate(input)).toEqual(required);
    });

    it('accepts a direct DLC dependency beside the target owner', async () => {
      const input = replacementInput(
        { enabled: true, injection: off },
        { [firstId]: [{ op: 'replace', path: '/injection/beautyRankings', value: true }] },
        { [dlcPackageId]: '^5.2.0', [ownerId]: '^1.0.0' },
      );

      expect(await characterPoolDlcDependencyRule.evaluate(input)).toEqual([]);
      expect(await relationsGraphRule.evaluate(input)).toEqual([]);
    });
  });
});

describe('card component relation targets', () => {
  it.each([
    ['dependency', componentIds.workshop],
    ['dependency', componentIds.legacy],
    ['dependency', 'daoyuan.realm.xuantian'],
    ['conflict', 'daoyuan.realm.immortal'],
  ] as const)('rejects a %s on card component %s with guidance toward the core or the DLC', async (relation, targetId) => {
    const draft = draftWithCharacters();
    draft.dependencies = { [dlcPackageId]: '^5.2.0' };
    if (relation === 'dependency') draft.dependencies[targetId] = '^5.2.0';
    else draft.conflicts[targetId] = '<5.4.0';

    const findings = await relationsGraphRule.evaluate(snapshotOf(draft));
    expect(findings).toEqual([expect.objectContaining({
      code: 'relation_target_card_component',
      locator: relationLocator(relation, targetId),
    })]);
    expect(findings[0]?.message).toContain('daoyuan.core');
    expect(findings[0]?.message).toContain(dlcPackageId);
  });

  it('accepts the core and catalog packages as targets', async () => {
    const draft = draftWithCharacters();
    draft.dependencies = { 'daoyuan.core': '^5.2.0', [dlcPackageId]: '^5.2.0' };

    expect(await relationsGraphRule.evaluate(snapshotOf(draft))).toEqual([]);
  });
});
