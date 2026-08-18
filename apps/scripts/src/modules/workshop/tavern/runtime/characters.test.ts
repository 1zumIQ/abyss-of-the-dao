import { describe, expect, it } from 'vitest';

import { createWorkshopCharacterRuntime } from './characters';

const seed = Object.freeze({
  coreVersion: '5.3.0',
  chatId: 'chat-identity',
  turn: 42,
});

function installed(displayName: string, entryId: string) {
  return {
    packageId: 'mod:publisher.example',
    version: '1.0.0',
    entryId,
    displayName,
    images: [],
  } as const;
}

describe('Workshop Tavern character runtime', () => {
  it('returns one deterministic unique legacy tuple independent of call order', async () => {
    const first = createWorkshopCharacterRuntime();
    first.replaceInstalledCharacters([
      installed('乙', 'entry-b'),
      installed('甲', 'entry-a'),
      installed('甲', 'entry-c'),
    ]);
    const firstTuple = await first.characters.randLegacy(seed);
    const firstSingle = await first.characters.rand(seed);

    const second = createWorkshopCharacterRuntime();
    second.replaceInstalledCharacters([
      installed('甲', 'entry-a'),
      installed('乙', 'entry-b'),
    ]);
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

  it('publishes one frozen schema-v2 index and clears unavailable snapshots', () => {
    const runtime = createWorkshopCharacterRuntime();
    expect(() => runtime.publicApi.images).toThrow(expect.objectContaining({
      code: 'WORKSHOP_IMAGES_UNAVAILABLE',
    }));

    runtime.replaceInstalledCharacters([{
      ...installed('林雪', 'entry-a'),
      images: [{
        url: 'https://images.example/portrait.webp',
        theme: 'default',
        tags: [],
      }],
    }, {
      ...installed('林雪', 'entry-b'),
      images: [{
        url: 'https://images.example/portrait.webp',
        theme: 'default',
        tags: [],
      }, {
        url: 'https://images.example/winter.webp',
        theme: 'variant_018f0f24-7b6c-7a11-8bc4-121212121212',
        tags: [],
        comment: '冬装',
      }],
    }]);

    const index = runtime.publicApi.images;
    expect(index).toEqual({
      schemaVersion: 2,
      data: {
        entities: {
          林雪: {
            type: 'character',
            images: [{
              url: 'https://images.example/portrait.webp',
              theme: 'default',
              tags: [],
            }, {
              url: 'https://images.example/winter.webp',
              theme: 'variant_018f0f24-7b6c-7a11-8bc4-121212121212',
              tags: [],
              comment: '冬装',
            }],
          },
        },
      },
    });
    expect(Object.isFrozen(runtime.publicApi)).toBe(true);
    expect(Object.isFrozen(index)).toBe(true);
    expect(Object.isFrozen(index.data)).toBe(true);
    expect(Object.isFrozen(index.data.entities)).toBe(true);
    expect(Object.isFrozen(index.data.entities['林雪']?.images)).toBe(true);
    expect(Object.isFrozen(index.data.entities['林雪']?.images[0]?.tags)).toBe(true);

    runtime.clear();
    expect(() => runtime.publicApi.images).toThrow(expect.objectContaining({
      code: 'WORKSHOP_IMAGES_UNAVAILABLE',
    }));
  });
});
