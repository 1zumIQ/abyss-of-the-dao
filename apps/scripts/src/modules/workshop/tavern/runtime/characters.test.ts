import { describe, expect, it } from 'vitest';

import { createWorkshopContentRuntime } from './characters';

const seed = Object.freeze({
  coreVersion: '5.3.0',
  chatId: 'chat-identity',
  turn: 42,
});

function installed(
  displayName: string,
  entryId: string,
  kind: 'worldbook' | 'character' = 'character',
) {
  return {
    packageId: 'mod:publisher.example',
    version: '1.0.0',
    entryId,
    kind,
    displayName,
    images: [],
  } as const;
}

describe('Workshop Tavern content runtime', () => {
  it('keeps random Character results deterministic and excludes Worldbooks', async () => {
    const first = createWorkshopContentRuntime();
    first.replaceInstalledEntities([
      installed('乙', 'entry-b'),
      installed('甲', 'entry-a'),
      installed('甲', 'entry-c'),
      installed('不参与随机的世界书', 'entry-worldbook', 'worldbook'),
    ]);
    const firstTuple = await first.characters.randLegacy(seed);
    const firstSingle = await first.characters.rand(seed);

    const second = createWorkshopContentRuntime();
    second.replaceInstalledEntities([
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
    const runtime = createWorkshopContentRuntime();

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

  it('publishes Character and Worldbook images in one frozen schema-v2 index', () => {
    const runtime = createWorkshopContentRuntime();
    expect(() => runtime.publicApi.images).toThrow(expect.objectContaining({
      code: 'WORKSHOP_IMAGES_UNAVAILABLE',
    }));

    runtime.replaceInstalledEntities([{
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
    }, {
      ...installed('玄门设定', 'entry-worldbook', 'worldbook'),
      images: [{
        url: 'https://images.example/sect.webp',
        theme: 'default',
        tags: ['map', 'lore'],
        comment: '宗门总览',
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
          玄门设定: {
            type: 'sect',
            images: [{
              url: 'https://images.example/sect.webp',
              theme: 'default',
              tags: ['map', 'lore'],
              comment: '宗门总览',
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

  it('rejects cross-kind image name collisions without publishing partial state', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceInstalledEntities([{
      ...installed('原角色', 'entry-original'),
      images: [{
        url: 'https://images.example/original.webp',
        theme: 'default',
        tags: [],
      }],
    }]);
    const previousImages = runtime.publicApi.images;
    const previousCharacter = await runtime.characters.rand(seed);

    expect(() => runtime.replaceInstalledEntities([{
      ...installed('同名实体', 'entry-character'),
      images: [{
        url: 'https://images.example/character.webp',
        theme: 'default',
        tags: [],
      }],
    }, {
      ...installed('同名实体', 'entry-worldbook', 'worldbook'),
      images: [{
        url: 'https://images.example/sect.webp',
        theme: 'default',
        tags: [],
      }],
    }])).toThrow('Workshop image entity type is ambiguous');

    expect(() => runtime.replaceInstalledEntities([{
      ...installed('另一同名实体', 'entry-character-without-image'),
    }, {
      ...installed('另一同名实体', 'entry-worldbook-with-image', 'worldbook'),
      images: [{
        url: 'https://images.example/sect-only.webp',
        theme: 'default',
        tags: [],
      }],
    }])).toThrow('Workshop image entity type is ambiguous');

    expect(runtime.publicApi.images).toBe(previousImages);
    await expect(runtime.characters.rand(seed)).resolves.toBe(previousCharacter);
  });
});
