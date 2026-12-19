import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { decodePersistedCardManifest, normalizeCardManifest } from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';
import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/domain/dymod/contracts';
import type { WorkshopTavernObservableEntryV2, WorkshopTavernRegexV1 } from '@daoyuan/domain/tavern';

import {
  projectTavernOriginalToWorkshopEntryContent,
  projectTavernRegexToWorkshopDymodRegexV1,
  projectTavernWorldbookToWorkshopDymodEntityV2,
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookObservableV2,
  projectWorkshopDymodWorldbookToTavernV2,
  WorkshopTavernOriginalUnrepresentableError,
} from './index';

const word = (maxLength: number) => fc.stringMatching(new RegExp(`^[a-z]{1,${maxLength}}$`, 'u'));
const label = fc.stringMatching(/^[A-Z][A-Za-z0-9]{0,11}$/u);
const depthPair = fc.record({
  minDepth: fc.option(fc.integer({ min: -1, max: 50 }), { nil: null }),
  maxDepth: fc.option(fc.integer({ min: 51, max: 9_999 }), { nil: null }),
});

const regexContentArb: fc.Arbitrary<WorkshopDymodRegexEntryV1> = fc.record({
  id: fc.uuid({ version: 4 }).map((id) => id.toLowerCase()),
  scriptName: label,
  disabled: fc.boolean(),
  runOnEdit: fc.boolean(),
  findRegex: word(12),
  trimStrings: fc.array(word(5), { maxLength: 3 }),
  replaceString: fc.stringMatching(/^[a-z]{0,12}$/u),
  placement: fc.subarray([1, 2, 3, 5, 6] as const),
  substituteRegex: fc.integer({ min: 0, max: 2 }),
  depths: depthPair,
  markdownOnly: fc.boolean(),
  promptOnly: fc.boolean(),
}).map(({ depths, placement, ...content }) => ({ ...content, ...depths, placement: [...placement] }));

const tavernRegexArb: fc.Arbitrary<WorkshopTavernRegexV1> = fc.record({
  id: fc.uuid({ version: 4 }).map((id) => id.toLowerCase()),
  scriptName: label,
  enabled: fc.boolean(),
  findRegex: word(12),
  replaceString: fc.stringMatching(/^[a-z]{0,12}$/u),
  trimStrings: fc.array(word(5), { maxLength: 3 }),
  source: fc.record({
    userInput: fc.boolean(),
    aiOutput: fc.boolean(),
    slashCommand: fc.boolean(),
    worldInfo: fc.boolean(),
    reasoning: fc.boolean(),
  }),
  destination: fc.record({ display: fc.boolean(), prompt: fc.boolean() }),
  runOnEdit: fc.boolean(),
  depths: depthPair,
}).map(({ depths, ...regex }) => ({ ...regex, ...depths }));

const timedEffect = fc.option(fc.integer({ min: 0, max: 20 }), { nil: null });

const worldbookArb: fc.Arbitrary<WorkshopDymodWorldbookEntryV1> = fc.record({
  id: fc.nat(10_000),
  keys: fc.array(word(6), { maxLength: 3 }),
  secondary_keys: fc.array(word(6), { maxLength: 3 }),
  comment: label,
  content: fc.stringMatching(/^[a-z]{0,24}$/u),
  constant: fc.boolean(),
  selective: fc.boolean(),
  insertion_order: fc.integer({ min: 0, max: 9_999 }),
  enabled: fc.boolean(),
  extensions: fc.record({
    position: fc.integer({ min: 0, max: 7 }),
    exclude_recursion: fc.boolean(),
    display_index: fc.nat(50),
    probability: fc.integer({ min: 0, max: 100 }),
    useProbability: fc.boolean(),
    depth: fc.integer({ min: 0, max: 9_999 }),
    selectiveLogic: fc.integer({ min: 0, max: 3 }),
    outlet_name: fc.stringMatching(/^[a-z]{0,6}$/u),
    group: fc.stringMatching(/^[a-z]{0,6}$/u),
    group_override: fc.boolean(),
    group_weight: fc.integer({ min: 1, max: 999_999 }),
    prevent_recursion: fc.boolean(),
    delay_until_recursion: fc.oneof(fc.boolean(), fc.integer({ min: 2, max: 9 })),
    scan_depth: fc.option(fc.integer({ min: 0, max: 1_000 }), { nil: null }),
    match_whole_words: fc.option(fc.boolean(), { nil: null }),
    use_group_scoring: fc.boolean(),
    case_sensitive: fc.option(fc.boolean(), { nil: null }),
    automation_id: fc.stringMatching(/^[a-z]{0,6}$/u),
    role: fc.integer({ min: 0, max: 2 }),
    vectorized: fc.boolean(),
    sticky: timedEffect,
    cooldown: timedEffect,
    delay: timedEffect,
    match_persona_description: fc.boolean(),
    match_character_description: fc.boolean(),
    match_character_personality: fc.boolean(),
    match_character_depth_prompt: fc.boolean(),
    match_scenario: fc.boolean(),
    match_creator_notes: fc.boolean(),
    triggers: fc.subarray(['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'] as const)
      .map((triggers) => [...triggers]),
    ignore_budget: fc.boolean(),
  }),
}).map((entry) => {
  const installable = entry.constant || !entry.extensions.vectorized || !entry.selective
    ? entry
    // Semantic matching with a secondary filter cannot be installed at all.
    : { ...entry, secondary_keys: [] };
  return {
    ...installable,
    position: installable.extensions.position === 0 ? 'before_char' as const : 'after_char' as const,
    use_regex: true as const,
  };
});

/** The forward projection's image of a body: every field it drops at its documented fixed value. */
function withFixedValues(entry: WorkshopDymodWorldbookEntryV1): WorkshopDymodWorldbookEntryV1 {
  const { extensions } = entry;
  const positive = (value: number | null) => (value !== null && value > 0 ? value : null);
  return {
    ...entry,
    secondary_keys: entry.selective && !entry.constant ? entry.secondary_keys : [],
    selective: true,
    extensions: {
      ...extensions,
      display_index: 0,
      probability: extensions.useProbability ? extensions.probability : 100,
      useProbability: true,
      vectorized: !entry.constant && extensions.vectorized,
      sticky: positive(extensions.sticky),
      cooldown: positive(extensions.cooldown),
      delay: positive(extensions.delay),
    },
  };
}

function worldbookObservable(
  entry: WorkshopDymodWorldbookEntryV1,
): Extract<WorkshopTavernObservableEntryV2, Readonly<{ kind: 'worldbook' }>> {
  const observable = projectWorkshopDymodWorldbookObservableV2(entry);
  if (observable.kind !== 'worldbook') throw new TypeError('Expected a Worldbook observable');
  return observable;
}

function identityOf(entry: WorkshopDymodWorldbookEntryV1) {
  return { id: entry.id, comment: entry.comment, enabled: entry.enabled, displayName: `Name ${entry.comment}` };
}

describe('inverse Regex projection', () => {
  it('restores current content from its V2 Tavern Regex exactly', () => {
    fc.assert(fc.property(regexContentArb, (content) => {
      const tavern = projectWorkshopDymodRegexToTavernV2(content, content.scriptName, content.id, !content.disabled);
      expect(projectTavernRegexToWorkshopDymodRegexV1(tavern)).toEqual(content);
    }));
  });

  it('restores content from its V1 Tavern Regex with substitution mode 0', () => {
    fc.assert(fc.property(regexContentArb, (generated) => {
      const content = { ...generated, substituteRegex: 0 };
      const tavern = projectWorkshopDymodRegexToTavernV1(content, content.scriptName, content.id, !content.disabled);
      expect(projectTavernRegexToWorkshopDymodRegexV1(tavern)).toEqual(content);
    }));
  });

  it('projects restored content back to the same CardManifest tavernRegex', () => {
    fc.assert(fc.property(tavernRegexArb, (tavernRegex) => {
      const content = projectTavernRegexToWorkshopDymodRegexV1(tavernRegex);
      expect(content.substituteRegex).toBe(0);
      expect(content.disabled).toBe(!tavernRegex.enabled);
      expect(projectWorkshopDymodRegexToTavernV1(
        content,
        tavernRegex.scriptName,
        tavernRegex.id,
        tavernRegex.enabled,
      )).toEqual(tavernRegex);
    }));
  });

  it('restores a built-in Regex of a shipped CardManifest', () => {
    const manifest = normalizeCardManifest(decodePersistedCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE));
    const builtin = manifest.entries.find(({ entryId }) => entryId === 'daoyuan.regex.mvu_statusbar');
    if (builtin?.kind !== 'regex' || builtin.tavernRegex === undefined) throw new TypeError('Missing fixture Regex');
    const content = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: builtin.tavernRegex });
    expect(content).toEqual({
      id: builtin.tavernRegex.id,
      scriptName: 'MVU状态栏',
      disabled: false,
      runOnEdit: false,
      findRegex: '<state>',
      trimStrings: [],
      replaceString: '<main />',
      placement: [1, 2],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
      markdownOnly: true,
      promptOnly: true,
    });
  });

  it('rejects a Tavern Regex that no Entry Content projects to', () => {
    const tavernRegex = fc.sample(tavernRegexArb, { numRuns: 1, seed: 7 })[0]!;
    for (const unrepresentable of [
      { ...tavernRegex, findRegex: '' },
      { ...tavernRegex, minDepth: 5, maxDepth: 5 },
      { ...tavernRegex, scriptName: '' },
    ]) {
      expect(() => projectTavernRegexToWorkshopDymodRegexV1(unrepresentable))
        .toThrow(WorkshopTavernOriginalUnrepresentableError);
    }
  });
});

describe('inverse Worldbook projection', () => {
  it('restores a body from its observable entry with the documented fixed values', () => {
    fc.assert(fc.property(worldbookArb, fc.constantFrom('worldbook' as const, 'character' as const), (entry, kind) => {
      const entity = projectTavernWorldbookToWorkshopDymodEntityV2(kind, worldbookObservable(entry), identityOf(entry));
      expect(entity).toEqual({
        displayName: `Name ${entry.comment}`,
        worldbook: withFixedValues(entry),
        images: [],
      });
    }));
  });

  it('projects a restored body back to the same Tavern entry', () => {
    fc.assert(fc.property(worldbookArb, (entry) => {
      const observable = worldbookObservable(entry);
      const { worldbook } = projectTavernOriginalToWorkshopEntryContent({
        kind: 'worldbook',
        observable,
        identity: identityOf(entry),
      });
      expect(projectWorkshopDymodWorldbookObservableV2(worldbook)).toEqual(observable);
      expect(projectWorkshopDymodWorldbookToTavernV2(worldbook, entry.comment, entry.enabled))
        .toEqual(projectWorkshopDymodWorldbookToTavernV2(entry, entry.comment, entry.enabled));
    }));
  });

  it('keeps the identity fields Tavern states outside behavior', () => {
    const entry = fc.sample(worldbookArb, { numRuns: 1, seed: 3 })[0]!;
    const entity = projectTavernWorldbookToWorkshopDymodEntityV2('character', worldbookObservable(entry), {
      id: 293,
      comment: '人物详情：桃幽',
      enabled: false,
      displayName: '桃幽',
    });
    expect(entity.displayName).toBe('桃幽');
    expect(entity.worldbook).toMatchObject({ id: 293, comment: '人物详情：桃幽', enabled: false });
    expect(entity).not.toHaveProperty('injection');
  });

  it('rejects observations outside the forward projection', () => {
    const entry = fc.sample(worldbookArb, { numRuns: 1, seed: 5 })[0]!;
    const observable = worldbookObservable(entry);
    for (const content of [
      { ...observable.content, useGroupScoring: 'same_as_global' as const },
      { ...observable.content, position: { ...observable.content.position, depth: 1.5 } },
      { ...observable.content, strategy: { ...observable.content.strategy, scanDepth: 1_001 } },
    ]) {
      expect(() => projectTavernWorldbookToWorkshopDymodEntityV2(
        'worldbook',
        { kind: 'worldbook', content },
        identityOf(entry),
      )).toThrow(WorkshopTavernOriginalUnrepresentableError);
    }
  });
});
