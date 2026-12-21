import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  upgradeWorkshopCharacterPoolSupersededRegex,
  isWorkshopCharacterPoolLegacyBody,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
} from './character-regex-contract';

const { coreVersions, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
const SLOTS = members.map(({ slot }) => slot);

/** SillyTavern reads `/pattern/flags`; anything else is a literal pattern without flags. */
function sillyTavernRegex(findRegex: string): RegExp {
  const match = /^\/([\w\W]+?)\/([gimsuy]*)$/u.exec(findRegex);
  return match ? new RegExp(match[1]!, match[2]) : new RegExp(findRegex);
}

describe('generated character-pool Regex contract', () => {
  it('for every slot, replaces every occurrence of its own placeholder and nothing else', () => {
    const pieceArb = fc.oneof(
      fc.constantFrom(...SLOTS.map((slot) => `[${slot}]`)),
      fc.constantFrom('[', ']', '/g', '林雪', ' ', '\n', 'RANDOM_NPC'),
      fc.string({ maxLength: 4 }),
    );
    fc.assert(
      fc.property(fc.array(pieceArb, { maxLength: 12 }), (pieces) => {
        const text = pieces.join('');
        for (const slot of SLOTS) {
          const find = sillyTavernRegex(workshopCharacterPoolFindRegex(slot));
          expect(find.global).toBe(true);
          expect(text.replace(find, '名')).toBe(text.split(`[${slot}]`).join('名'));
        }
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });

  it('for every core version and slot, gives each reviewed replacement distinct bytes', () => {
    const owners = new Map<string, string>();
    coreVersions.forEach((coreVersion) => {
      SLOTS.forEach((slot, slotIndex) => {
        const owner = `${coreVersion}/${slot}`;
        for (const replacement of [
          workshopCharacterPoolReplaceString(coreVersion, slotIndex),
          ...workshopCharacterPoolSupersededReplaceStrings(coreVersion, slotIndex),
        ]) {
          expect(owners.get(replacement) ?? owner).toBe(owner);
          owners.set(replacement, owner);
        }
      });
    });
    expect(owners.size).toBe(coreVersions.length * SLOTS.length * 2);
  });

  it('for every core version and slot, upgrades a superseded body once and keeps every other field', () => {
    const extraArb = fc.record({ id: fc.uuid(), disabled: fc.boolean(), placement: fc.array(fc.nat(5), { maxLength: 3 }) });
    fc.assert(
      fc.property(extraArb, (extra) => {
        coreVersions.forEach((coreVersion) => {
          SLOTS.forEach((slot, slotIndex) => {
            for (const superseded of workshopCharacterPoolSupersededReplaceStrings(coreVersion, slotIndex)) {
              const body = { ...extra, findRegex: `/\\[${slot}\\]/`, replaceString: superseded };
              const upgraded = upgradeWorkshopCharacterPoolSupersededRegex(slotIndex, body);

              expect(upgraded).toEqual({
                ...extra,
                findRegex: workshopCharacterPoolFindRegex(slot),
                replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
              });
              expect(upgradeWorkshopCharacterPoolSupersededRegex(slotIndex, upgraded!)).toBeNull();
              // Another slot never claims this slot's superseded body.
              const other = (slotIndex + 1) % SLOTS.length;
              expect(upgradeWorkshopCharacterPoolSupersededRegex(other, body)).toBeNull();
            }
          });
        });
      }),
      { numRuns: 20, seed: 20261227 },
    );
  });

  it('never upgrades a body whose replacement is not a reviewed superseded template', () => {
    fc.assert(
      fc.property(fc.nat(SLOTS.length - 1), fc.string({ maxLength: 40 }), (slotIndex, replaceString) => {
        expect(upgradeWorkshopCharacterPoolSupersededRegex(slotIndex, { findRegex: '', replaceString })).toBeNull();
      }),
      { numRuns: 100, seed: 20261228 },
    );
  });

  it('accepts only reviewed current or superseded pool bodies', () => {
    const coreVersion = coreVersions[0]!;
    const slotIndex = 0;
    const slot = SLOTS[slotIndex]!;
    const findRegex = workshopCharacterPoolFindRegex(slot);
    expect(isWorkshopCharacterPoolLegacyBody(
      coreVersion,
      slotIndex,
      { findRegex, replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex) },
    )).toBe(true);
    expect(isWorkshopCharacterPoolLegacyBody(
      coreVersion,
      slotIndex,
      { findRegex, replaceString: 'ARBITRARY_USER_EDIT' },
    )).toBe(false);
  });
});
