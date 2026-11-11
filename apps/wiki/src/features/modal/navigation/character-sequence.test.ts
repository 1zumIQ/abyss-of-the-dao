import { describe, expect, it } from 'vitest';

import {
  modalCharacterSequencePath,
  resolveModalCharacterSequence,
  type ModalCharacterSequenceEntry,
} from './character-sequence';

const LIN = 'workshop:0198c0de-0000-7000-8000-000000000001';
const SU = 'workshop:0198c0de-0000-7000-8000-000000000004';
const MAYOR = 'workshop:0198c0de-0000-7000-8000-000000000006';

function resolve(current: ModalCharacterSequenceEntry, entries: readonly ModalCharacterSequenceEntry[]) {
  return resolveModalCharacterSequence({
    current,
    characterSequenceEntries: entries,
    modalNavigationDepth: 0,
    supportsSequentialCharacterNavigation: true,
  });
}

describe('the Modal character sequence', () => {
  it('steps through Workshop characters by entry ID, wrapping at the ends', () => {
    const entries = [{ workshopEntryId: LIN }, { workshopEntryId: SU }, { workshopEntryId: MAYOR }];

    expect(resolve({ workshopEntryId: LIN }, entries)).toEqual({
      currentIndex: 0,
      canNavigate: true,
      previousEntry: { workshopEntryId: MAYOR },
      nextEntry: { workshopEntryId: SU },
    });
  });

  it('finds a builtin character listed under another version by its name, never a Workshop entry', () => {
    const entries: ModalCharacterSequenceEntry[] = [
      { workshopEntryId: LIN },
      { version: 'v51', name: '林若悠' },
      { version: 'v51', name: '乔梦玉' },
    ];

    expect(resolve({ version: 'v52', name: '林若悠' }, entries).currentIndex).toBe(1);
    expect(resolve({ version: 'v52', name: LIN }, entries).currentIndex).toBe(-1);
  });

  it('opens a Workshop entry by its route, and a builtin character in the portrait variant named', () => {
    expect(modalCharacterSequencePath({ workshopEntryId: SU }, 'female'))
      .toBe('/characters/workshop/0198c0de-0000-7000-8000-000000000004');
    expect(modalCharacterSequencePath({ version: 'v51', name: '乔梦玉' }, 'female'))
      .toBe('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89?portrait=female');
  });
});
