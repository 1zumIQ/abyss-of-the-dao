import { describe, expect, it } from 'vitest';

import { createWorkshopCharacterRuntime } from './characters';

const seed = Object.freeze({
  coreVersion: '5.3.0',
  chatId: 'chat-identity',
  turn: 42,
});

describe('Workshop Tavern character runtime', () => {
  it('returns one deterministic unique legacy tuple independent of call order', async () => {
    const first = createWorkshopCharacterRuntime();
    first.replaceInstalledCharacters(['乙', '甲', '甲']);
    const firstTuple = await first.characters.randLegacy(seed);
    const firstSingle = await first.characters.rand(seed);

    const second = createWorkshopCharacterRuntime();
    second.replaceInstalledCharacters(['甲', '乙']);
    const reorderedSeed = {
      turn: seed.turn,
      chatId: seed.chatId,
      coreVersion: seed.coreVersion,
    };
    const secondSingle = await second.characters.rand(reorderedSeed);
    const secondTuple = await second.characters.randLegacy(reorderedSeed);

    expect(firstTuple).toEqual(secondTuple);
    expect(firstSingle).toBe(secondSingle);
    expect(firstTuple).toHaveLength(8);
    expect(new Set(firstTuple).size).toBe(8);
    expect(Object.isFrozen(first.characters)).toBe(true);
    expect(Object.isFrozen(firstTuple)).toBe(true);
  });

  it('fails closed for unknown cores and malformed seeds', async () => {
    const runtime = createWorkshopCharacterRuntime();

    await expect(runtime.characters.randLegacy({
      ...seed,
      coreVersion: '9.9.9',
    })).resolves.toBeNull();
    await expect(runtime.characters.rand({
      ...seed,
      turn: -1,
    })).resolves.toBeNull();
    await expect(runtime.characters.randLegacy({
      ...seed,
      chatId: '',
    })).resolves.toBeNull();
  });
});
