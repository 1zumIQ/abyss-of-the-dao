import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { describe, expect, it } from 'vitest';

import {
  createValidTrustedCatalog,
  createValidValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { characterInjectionDependencyRule } from './character-injection-dependency';
import { packageLocator } from '../findings';
import { relationsGraphRule } from './relations';

const injectionId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;

function draftWithCharacters(enabledStates: readonly boolean[] = [true]) {
  const draft = createValidValidationDraft();
  const entry = draft.entries[validationTestIds.entryId];
  if (entry.type !== 'worldbook') throw new Error('Expected worldbook fixture');
  draft.entries = Object.fromEntries(enabledStates.map((enabled, index) => [
    `entry_01890d57-02d8-7cc1-98a1-${index.toString().padStart(12, '0')}`,
    {
      type: 'character' as const,
      content: {
        ...entry.content,
        displayName: `角色${index}`,
        worldbook: { ...entry.content.worldbook, id: index, enabled },
      },
    },
  ]));
  draft.ordering.worldbookOrder = Object.keys(draft.entries);
  return draft;
}

describe('character injection dependency rule', () => {
  it.each([
    { enabled: [true] },
    { enabled: [true, true] },
    { enabled: [false, true, false] },
  ])('reports one repair location for enabled character states $enabled', async ({ enabled }) => {
    const findings = await characterInjectionDependencyRule.evaluate(
      createValidValidationSnapshot({ draft: draftWithCharacters(enabled) }),
    );

    expect(findings).toEqual([expect.objectContaining({
      code: 'character_injection_dependency_required',
      locator: packageLocator('/dependencies'),
      relatedLocators: [],
    })]);
  });

  it.each([
    [{ beautyRankings: false, automaticEncounters: false }, 0],
    [{ beautyRankings: false }, 1],
    [{ automaticEncounters: false }, 1],
  ] as const)('requires the component only for active pools (%j)', async (injection, count) => {
    const draft = draftWithCharacters();
    const entry = Object.values(draft.entries)[0]!;
    if (entry.type !== 'character') throw new Error('Expected character fixture');
    entry.content.injection = injection;
    const findings = await characterInjectionDependencyRule.evaluate(createValidValidationSnapshot({ draft }));
    expect(findings).toHaveLength(count);
  });

  it('allows ordinary worldbook and Regex entries without the injection component', async () => {
    const draft = createValidValidationDraft();
    const regexId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
    draft.entries[regexId] = {
      type: 'regex',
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

    expect(await characterInjectionDependencyRule.evaluate(
      createValidValidationSnapshot({ draft }),
    )).toEqual([]);
  });

  it('allows drafts containing only disabled characters', async () => {
    expect(await characterInjectionDependencyRule.evaluate(
      createValidValidationSnapshot({ draft: draftWithCharacters([false, false]) }),
    )).toEqual([]);
  });

  it.each(['5.2.0', '^5.2.0', '>=5.0.0 <6.0.0'])('accepts a direct dependency on %s', async (range) => {
    const draft = draftWithCharacters();
    draft.dependencies = { [injectionId]: range };
    const snapshot = createValidValidationSnapshot({ draft });

    expect(await characterInjectionDependencyRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
    expect(snapshot.draft.data.dependencies[injectionId]).toBe(range);
  });

  it.each(['core', 'legacy', 'conflict'] as const)('does not substitute the %s declaration', async (relation) => {
    const draft = draftWithCharacters();
    if (relation === 'legacy') {
      draft.dependencies[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy] = '^5.2.0';
    }
    if (relation === 'conflict') draft.conflicts[injectionId] = '*';

    expect(await characterInjectionDependencyRule.evaluate(
      createValidValidationSnapshot({ draft }),
    )).toEqual([expect.objectContaining({ code: 'character_injection_dependency_required' })]);
  });

  it('requires an explicit declaration even when the injection component resolves transitively', async () => {
    const draft = draftWithCharacters();
    const catalog = createValidTrustedCatalog();
    const parentId = 'dlc:daoyuan.characters';
    draft.dependencies = { [parentId]: '1.0.0' };
    catalog.packages.push({
      id: parentId,
      type: 'dlc',
      availability: 'available',
      releases: [{
        contentVersion: 1,
        version: '1.0.0',
        availability: 'available',
        artifactSha256: 'a'.repeat(64),
        blobIds: [],
        dependencies: { [injectionId]: '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    });
    const snapshot = createValidValidationSnapshot({ draft, catalog });

    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
    expect(await characterInjectionDependencyRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'character_injection_dependency_required' }),
    ]);
  });

  it.each([
    ['not-semver', 'relation_range_invalid'],
    ['^5.2.0-beta.1', 'relation_prerelease_forbidden'],
    ['^99.0.0', 'dependency_graph_unresolvable'],
  ])('leaves invalid or unavailable range %s to the relation graph', async (range, code) => {
    const draft = draftWithCharacters();
    draft.dependencies[injectionId] = range;
    const snapshot = createValidValidationSnapshot({ draft });

    expect(await characterInjectionDependencyRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code }),
    ]);
  });

  it('leaves missing catalog targets to the relation graph', async () => {
    const draft = draftWithCharacters();
    draft.dependencies[injectionId] = '^5.2.0';
    const catalog = createValidTrustedCatalog();
    catalog.cardManifests[0].components = catalog.cardManifests[0].components.filter(
      ({ id }) => id !== injectionId,
    );
    const snapshot = createValidValidationSnapshot({ draft, catalog });

    expect(await characterInjectionDependencyRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'relation_target_unknown' }),
    ]);
  });
});
