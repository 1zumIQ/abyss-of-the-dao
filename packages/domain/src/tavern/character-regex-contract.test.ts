import jsonPatch from 'fast-json-patch';

const { applyPatch, compare } = jsonPatch;
import { describe, expect, it } from 'vitest';

import {
  isWorkshopCharacterPoolSlotBody,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
  workshopCharacterPoolSupersededReplaceStrings,
} from './character-regex-contract';

const { coreVersions, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/** A card's source Regex of one slot, as Entry Content holds it. */
function sourceRegex(slotIndex: number) {
  return {
    scriptName: `随机人物注入 ${slotIndex}`,
    enabled: slotIndex % 2 === 0,
    findRegex: `/\\[${members[slotIndex]!.slot}\\]`,
    replaceString: '<%= legacy %>',
    trimStrings: ['trim'],
    placement: [1, 2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: 4,
  };
}

const everySlot = coreVersions.flatMap((coreVersion) => members.map((_member, slotIndex) => [
  coreVersion, slotIndex,
] as const));

describe('character-pool DLC slot patches', () => {
  it('names the one official DLC that patches the eight slots', () => {
    // Shipped identities: the DLC package ID and the eight source slots it targets.
    expect(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId).toBe('dlc:daoyuan.workshop_character_pool');
    expect(members).toHaveLength(8);
  });

  it.each(everySlot)('for core %s slot %i, changes exactly the find expression and the replacement', (coreVersion, slotIndex) => {
    const original = sourceRegex(slotIndex);
    const patch = workshopCharacterPoolSlotPatch(coreVersion, slotIndex);
    const patched = applyPatch(structuredClone(original), structuredClone([...patch]), true, false)
      .newDocument;

    expect(patch.map(({ op, path }) => `${op} ${path}`)).toEqual(['replace /findRegex', 'replace /replaceString']);
    expect(compare(original, patched).map(({ path }) => path).sort())
      .toEqual(['/findRegex', '/replaceString']);
    expect(isWorkshopCharacterPoolSlotBody(coreVersion, slotIndex, patched)).toBe(true);
  });

  it('gives each core version and slot its own body', () => {
    const bodies = everySlot.map(([coreVersion, slotIndex]) => (
      JSON.stringify(workshopCharacterPoolSlotPatch(coreVersion, slotIndex))
    ));
    expect(new Set(bodies).size).toBe(everySlot.length);
  });

  it('rejects an unknown slot', () => {
    expect(() => workshopCharacterPoolSlotPatch(coreVersions[0], members.length)).toThrow(RangeError);
  });
});

describe('recognized character-pool slot bodies', () => {
  const [coreVersion, otherCoreVersion] = coreVersions;
  const slotIndex = 3;
  const current = Object.fromEntries(
    workshopCharacterPoolSlotPatch(coreVersion, slotIndex).map(({ path, value }) => [path.slice(1), value]),
  ) as { findRegex: string; replaceString: string };

  it('recognizes the current template of its own core version and slot', () => {
    expect(isWorkshopCharacterPoolSlotBody(coreVersion, slotIndex, current)).toBe(true);
  });

  it.each([
    ['a superseded template', {
      ...current,
      replaceString: workshopCharacterPoolSupersededReplaceStrings(coreVersion, slotIndex)[0]!,
    }],
    ['the source expression', { ...current, findRegex: sourceRegex(slotIndex).findRegex }],
    ['an edited replacement', { ...current, replaceString: `${current.replaceString} ` }],
  ])('does not recognize %s', (_name, body) => {
    expect(isWorkshopCharacterPoolSlotBody(coreVersion, slotIndex, body)).toBe(false);
  });

  it('does not recognize the template of another core version or slot', () => {
    expect(isWorkshopCharacterPoolSlotBody(otherCoreVersion!, slotIndex, current)).toBe(false);
    expect(isWorkshopCharacterPoolSlotBody(coreVersion, slotIndex + 1, current)).toBe(false);
  });
});
