import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createWorkshopContentRuntime,
  type RuntimeCharacterSeed,
  type WorkshopContentRuntime,
} from './content';

const seed = Object.freeze({
  coreVersion: '5.3.0',
  chatId: 'chat-identity',
  turn: 42,
});
const workshopOrigin = 'https://workshop.example.com';
afterEach(() => { vi.unstubAllGlobals(); });

function entryIdFor(value: string): string {
  let hash = 0x811c9dc5;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const suffix = hash.toString(16).padStart(8, '0')
    + value.length.toString(16).padStart(4, '0');
  return `entry_01890d57-02d8-7cc1-98a1-${suffix}`;
}

function installed(
  displayName: string,
  entryId: string,
  kind: 'worldbook' | 'character' = 'character',
) {
  return {
    packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.example',
    packageDisplayName: '雪境奇谭',
    version: '1.0.0',
    entryId: entryIdFor(entryId),
    kind,
    displayName,
    primaryKeys: [],
    images: [],
  } as const;
}

async function findInstalledSeed(
  runtime: WorkshopContentRuntime,
  displayName: string,
): Promise<RuntimeCharacterSeed> {
  for (let turn = 0; turn < 512; turn += 1) {
    const candidate = Object.freeze({ ...seed, turn });
    if ((await runtime.characters.randLegacy(candidate))?.includes(displayName)) {
      return candidate;
    }
  }
  throw new TypeError('Installed character was not selected');
}

describe('Workshop Tavern content runtime', () => {
  it('preserves seeded character selections without SubtleCrypto', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceInstalledEntities([installed('青禾', 'entry-a'), installed('林雪', 'entry-b')], workshopOrigin);
    const native = [await runtime.characters.rand(seed), await runtime.characters.randLegacy(seed)];
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const insecureRuntime = createWorkshopContentRuntime();
    insecureRuntime.replaceInstalledEntities([installed('青禾', 'entry-a'), installed('林雪', 'entry-b')], workshopOrigin);
    expect([await insecureRuntime.characters.rand(seed), await insecureRuntime.characters.randLegacy(seed)]).toEqual(native);
  });
  it('keeps random Character results deterministic and excludes Worldbooks', async () => {
    const first = createWorkshopContentRuntime();
    first.replaceInstalledEntities([
      installed('乙', 'entry-b'),
      installed('甲', 'entry-a'),
      installed('甲', 'entry-c'),
      installed('不参与随机的世界书', 'entry-worldbook', 'worldbook'),
    ], workshopOrigin);
    const firstTuple = await first.characters.randLegacy(seed);
    const firstSingle = await first.characters.rand(seed);

    const second = createWorkshopContentRuntime();
    second.replaceInstalledEntities([
      installed('甲', 'entry-a'),
      installed('乙', 'entry-b'),
    ], workshopOrigin);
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

  it('publishes entries and images in one frozen content snapshot', () => {
    const runtime = createWorkshopContentRuntime();
    const empty = runtime.replaceInstalledEntities([], workshopOrigin);
    expect(empty.entries.data.entries).toEqual([]);
    expect(empty.images).toEqual({ status: 'empty' });

    const snapshot = runtime.replaceInstalledEntities([{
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
    }], workshopOrigin);

    expect(snapshot.images).toMatchObject({
      status: 'available',
      value: {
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
      },
    });
    if (snapshot.images.status !== 'available') {
      throw new TypeError('Expected an image index');
    }
    const index = snapshot.images.value;
    expect(Object.isFrozen(index)).toBe(true);
    expect(Object.isFrozen(index.data)).toBe(true);
    expect(Object.isFrozen(index.data.entities)).toBe(true);
    expect(Object.isFrozen(index.data.entities['林雪']?.images)).toBe(true);
    expect(Object.isFrozen(index.data.entities['林雪']?.images[0]?.tags)).toBe(true);

    expect(snapshot.entries.data.entries).toHaveLength(3);
    expect(snapshot.entries.data.entries.every(
      (entry) => entry.packageDisplayName === '雪境奇谭',
    )).toBe(true);
    expect(snapshot.entries.data.entries.every((entry) => (
      !('href' in entry) && !('embedHref' in entry)
    ))).toBe(true);

    runtime.clear();
    expect(runtime.replaceInstalledEntities([], workshopOrigin).images)
      .toEqual({ status: 'empty' });
  });

  it('reuses unchanged projections and retains an entry revision across image-only changes', () => {
    const runtime = createWorkshopContentRuntime();
    const entity = installed('林雪', 'entry-cache');
    const first = runtime.replaceInstalledEntities([entity], workshopOrigin);
    const unchanged = runtime.replaceInstalledEntities(
      [entity],
      workshopOrigin,
    );

    expect(unchanged).toBe(first);
    expect(unchanged.entries).toBe(first.entries);

    runtime.clear();
    const restored = runtime.replaceInstalledEntities([entity], workshopOrigin);
    expect(restored).toBe(first);

    const imageChanged = runtime.replaceInstalledEntities([{
      ...entity,
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin);
    expect(imageChanged).not.toBe(first);
    expect(imageChanged.entries).toBe(first.entries);
    expect(imageChanged.entries.data.revision).toBe(
      first.entries.data.revision,
    );
    expect(imageChanged.images.status).toBe('available');

    const packageDisplayNameChanged = runtime.replaceInstalledEntities([{
      ...entity,
      packageDisplayName: '雪境奇谭·新篇',
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin);
    expect(packageDisplayNameChanged.entries).not.toBe(first.entries);
    expect(packageDisplayNameChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
    expect(packageDisplayNameChanged.entries.data.entries[0]
      ?.packageDisplayName).toBe('雪境奇谭·新篇');

    const primaryKeysChanged = runtime.replaceInstalledEntities([{
      ...entity,
      primaryKeys: ['雪姬'],
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin);
    expect(primaryKeysChanged.entries).not.toBe(first.entries);
    expect(primaryKeysChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
    expect(primaryKeysChanged.entries.data.entries[0]?.primaryKeys)
      .toEqual(['雪姬']);
    expect(runtime.replaceInstalledEntities([{
      ...entity,
      primaryKeys: ['雪姬'],
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin)).toBe(primaryKeysChanged);

    const originChanged = runtime.replaceInstalledEntities(
      [entity],
      'https://workshop-alt.example.com',
    );
    expect(originChanged.entries).not.toBe(first.entries);
    expect(originChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
  });

  it('isolates image ambiguity from valid entries and random candidates', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceInstalledEntities([{
      ...installed('原角色', 'entry-original'),
      images: [{
        url: 'https://images.example/original.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin);

    const ambiguous = runtime.replaceInstalledEntities([{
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
    }], workshopOrigin);

    expect(ambiguous.images).toEqual({ status: 'invalid' });
    expect(ambiguous.entries.data.entries).toHaveLength(2);
    const ambiguousSeed = await findInstalledSeed(
      runtime,
      '同名实体',
    );
    expect((await runtime.characters.randLegacy(ambiguousSeed))?.includes(
      '同名实体',
    )).toBe(true);

    const imageSparseAmbiguity = runtime.replaceInstalledEntities([{
      ...installed('另一同名实体', 'entry-character-without-image'),
    }, {
      ...installed('另一同名实体', 'entry-worldbook-with-image', 'worldbook'),
      images: [{
        url: 'https://images.example/sect-only.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin);
    expect(imageSparseAmbiguity.images).toEqual({ status: 'invalid' });
    expect(imageSparseAmbiguity.entries.data.entries).toHaveLength(2);
  });
});
