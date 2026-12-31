// @vitest-environment node

import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { characterPoolCandidates } from '@daoyuan/domain/tavern/character-pool';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createWorkshopContentRuntime,
  type BuiltinCharacter,
  type RuntimeCharacterSeed,
  type WorkshopContentRuntime,
} from './content';
import { runPromise } from '@daoyuan/effect-kit/run';

const seed = Object.freeze({
  coreVersion: '5.3.0',
  chatId: 'chat-identity',
  turn: 42,
});
function builtins(...uids: number[]) {
  return new Map<number, BuiltinCharacter>(uids.map(uid => [uid, { primaryKeys: [] }]));
}
const stockBuiltins = builtins(...Array.from({ length: 400 }, (_, uid) => uid));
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
    worldbookName: 'Managed',
    uid: 1,
    images: [],
  } as const;
}

async function findInstalledSeed(
  runtime: WorkshopContentRuntime,
  displayName: string,
): Promise<RuntimeCharacterSeed> {
  for (let turn = 0; turn < 512; turn += 1) {
    const candidate = Object.freeze({ ...seed, turn });
    if ((await runPromise(runtime.characters.randLegacy(candidate)))?.includes(displayName)) {
      return candidate;
    }
  }
  throw new TypeError('Installed character was not selected');
}

describe('Workshop Tavern content runtime', () => {
  it.each([
    [151, '侯小妹'], [72, '噬魂'], [290, '卡斯蒂利亚·哈布斯堡'],
  ] as const)('uses the permanent identity for builtin uid %s despite keyword aliases', async (uid, name) => {
    const runtime = createWorkshopContentRuntime();
    for (const coreVersion of ['5.2.0', '5.3.0', '5.4.0', '5.4.2']) {
      runtime.replaceContent([], workshopOrigin, builtins(uid));
      await expect(runPromise(runtime.characters.rand({ ...seed, coreVersion }))).resolves.toBe(name);
      runtime.replaceContent([], workshopOrigin);
      await expect(runPromise(runtime.characters.rand({ ...seed, coreVersion }))).resolves.toBeNull();
    }
  });

  it('preserves each stock 5.6 roster and filters only the affected slots after a patch', async () => {
    const { card } = await loadPublishedCardCoreSnapshot('5.6.0');
    const pools = getWorkshopLegacyCharacterPools(card.coreVersion)!;
    const enabled = card.entries.flatMap(entry => entry.defaultEnabled && entry.sourceBinding.sourceType === 'worldbook'
      ? [entry.sourceBinding.sourceId] : []);
    const inactive = { displayName: 'Extra', injection: { beautyRankings: false, automaticEncounters: false } };
    const members = builtins(...enabled);
    const stock = characterPoolCandidates(pools, members, [inactive]);
    expect(stock.map(names => new Set(names))).toEqual(pools.map(names => new Set(names)));
    members.set(151, { primaryKeys: [], injection: { automaticEncounters: false } });
    const patched = characterPoolCandidates(pools, members, []);
    expect(patched[0]).not.toContain('侯小妹');
    expect(patched.slice(4)).toEqual(stock.slice(4));
  });

  it('filters built-in draws by merged participation without disabling the entry', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceContent([], workshopOrigin, new Map([
      [151, { primaryKeys: [], injection: { automaticEncounters: false, beautyRankings: false } }],
    ]));
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
    runtime.replaceContent([], workshopOrigin, builtins(151));
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBe('侯小妹');
  });

  it('keeps the shipped compound choice only while both source characters are enabled', async () => {
    const runtime = createWorkshopContentRuntime();
    const selections = () => Promise.all(Array.from({ length: 32 }, (_, turn) => (
      runPromise(runtime.characters.rand({ ...seed, coreVersion: '5.2.0', turn }))
    )));
    runtime.replaceContent([], workshopOrigin, builtins(259, 306));
    expect(await selections()).toContain('柳青螭,顾清清');
    for (const uid of [259, 306]) {
      runtime.replaceContent([], workshopOrigin, builtins(uid));
      expect(await selections()).not.toContain('柳青螭,顾清清');
    }
  });

  it('filters builtins by source entry identity and restores deterministic selections on re-enable', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceContent([], workshopOrigin, stockBuiltins);
    const original = await runPromise(runtime.characters.randLegacy(seed));
    const single = await runPromise(runtime.characters.rand(seed));
    expect(original).toHaveLength(8);
    expect(single).not.toBeNull();

    // uid 42 is 林雪, independent of the displayed entry name or trigger aliases.
    runtime.replaceContent([], workshopOrigin, builtins(42));
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBe('林雪');
    expect(await runPromise(runtime.characters.randLegacy(seed))).toContain('林雪');
    runtime.replaceContent([], workshopOrigin);
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();

    runtime.replaceContent([], workshopOrigin, stockBuiltins);
    await expect(runPromise(runtime.characters.randLegacy(seed))).resolves.toEqual(original);
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBe(single);
    runtime.replaceContent([], workshopOrigin, builtins(999_999));
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
    await expect(runPromise(runtime.characters.randLegacy(seed))).resolves.toBeNull();
  });

  it('keeps installed characters independent of builtin switches and clears every candidate', async () => {
    const runtime = createWorkshopContentRuntime();
    const characters = Array.from({ length: 8 }, (_, index) => installed(`工坊角色${index}`, `entry-${index}`));
    runtime.replaceContent(characters, workshopOrigin);
    expect(new Set(await runPromise(runtime.characters.randLegacy(seed))))
      .toEqual(new Set(characters.map(({ displayName }) => displayName)));
    expect(characters.map(({ displayName }) => displayName)).toContain(await runPromise(runtime.characters.rand(seed)));

    runtime.replaceContent(characters.slice(1), workshopOrigin);
    const partial = await runPromise(runtime.characters.randLegacy(seed));
    expect(partial?.filter((name) => name.startsWith('[RANDOM_'))).toHaveLength(1);
    expect(partial).not.toContain(characters[0].displayName);
    expect(await runPromise(runtime.characters.rand(seed))).not.toBe(characters[0].displayName);
    runtime.clear();
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
    await expect(runPromise(runtime.characters.randLegacy(seed))).resolves.toBeNull();
  });

  it.each([[4, 0], [0, 4], [4, 2], [2, 4]])(
    'fills %i encounter and %i ranking slots independently with one field missing',
    async (encounters, rankings) => {
      const runtime = createWorkshopContentRuntime();
      const make = (count: number, pool: string, injection: { beautyRankings?: boolean; automaticEncounters?: boolean }) =>
        Array.from({ length: count }, (_, index) => ({
          ...installed(`${pool}${index}`, `${pool}${index}`), injection,
        }));
      const encounterOnly = make(encounters, 'Encounter', { beautyRankings: false });
      const rankingOnly = make(rankings, 'Ranking', { automaticEncounters: false });
      runtime.replaceContent([
        ...encounterOnly, ...rankingOnly, ...make(1, 'Story', { beautyRankings: false, automaticEncounters: false }),
      ], workshopOrigin);
      const names = await runPromise(runtime.characters.randLegacy(seed));
      if (!names) throw new Error('Expected a partial selection');
      for (const [offset, candidates] of [[0, encounterOnly], [4, rankingOnly]] as const) {
        const group = names.slice(offset, offset + 4);
        expect(group.filter((name) => !name.startsWith('[')).sort()).toEqual(candidates.map((c) => c.displayName).sort());
        group.forEach((name, index) => {
          if (name.startsWith('[')) expect(name).toBe(`[${WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[offset + index]!.slot}]`);
        });
      }
    },
  );

  it.each([0, 4])('allows a legacy character with no switches into pool offset %i', async (offset) => {
    const runtime = createWorkshopContentRuntime();
    // Four entries only qualify for the opposite pool, leaving the legacy
    // entry as the only eligible name in this one.
    const injection = offset === 0 ? { automaticEncounters: false } : { beautyRankings: false };
    runtime.replaceContent([installed('Legacy', 'old'), ...Array.from({ length: 4 }, (_, index) => ({
      ...installed(`Peer ${index}`, `peer-${index}`), injection,
    }))], workshopOrigin);
    const selected = await runPromise(runtime.characters.randLegacy(seed));
    expect(selected?.slice(offset, offset + 4)).toContain('Legacy');
  });

  it('excludes the alias of an ineligible built-in when a mod supplies the same name', async () => {
    const runtime = createWorkshopContentRuntime();
    const mod = { ...installed('小翠', 'mod'), primaryKeys: ['Mod alias'], injection: { beautyRankings: false } };
    runtime.replaceContent([mod], workshopOrigin, new Map([
      [277, { primaryKeys: ['Builtin alias'], injection: { automaticEncounters: false, beautyRankings: false } }],
    ]));
    const names = await runPromise(runtime.characters.randLegacy({ ...seed, coreVersion: '5.6.0' }));
    expect(runtime.scanTerms(names!, [0], '5.6.0')).toEqual(['小翠', 'Mod alias']);
  });

  it('uses only eligible same-name sources for scan keys and activation evidence', async () => {
    const runtime = createWorkshopContentRuntime();
    const ranking = { ...installed('Shared', 'rank'), uid: 10, primaryKeys: ['Rank key'], injection: { automaticEncounters: false } };
    const encounter = { ...installed('Shared', 'meet'), uid: 11, primaryKeys: ['Meet key'], injection: { beautyRankings: false } };
    runtime.replaceContent([ranking, encounter], workshopOrigin);
    const names = await runPromise(runtime.characters.randLegacy(seed));
    if (!names) throw new Error('Expected one selected slot');
    const slot = names.indexOf('Shared');
    const eligible = slot < 4 ? encounter : ranking;
    expect(runtime.scanTerms(names, [0, 1, 2, 3, 4, 5, 6, 7], '5.4.2')).toEqual(['Shared', ...eligible.primaryKeys]);
    expect(runtime.characterEntries(names).map(({ uid }) => uid)).toEqual([eligible.uid]);
  });

  it('preserves seeded character selections without SubtleCrypto', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceContent([installed('青禾', 'entry-a'), installed('林雪', 'entry-b')], workshopOrigin, stockBuiltins);
    const native = [await runPromise(runtime.characters.rand(seed)), await runPromise(runtime.characters.randLegacy(seed))];
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const insecureRuntime = createWorkshopContentRuntime();
    insecureRuntime.replaceContent([installed('青禾', 'entry-a'), installed('林雪', 'entry-b')], workshopOrigin, stockBuiltins);
    expect([await runPromise(insecureRuntime.characters.rand(seed)), await runPromise(insecureRuntime.characters.randLegacy(seed))]).toEqual(native);
  });

  it('retries seeded character selections after a failed digest', async () => {
    const content = [installed('青禾', 'entry-a'), installed('林雪', 'entry-b')];
    const reference = createWorkshopContentRuntime();
    reference.replaceContent(content, workshopOrigin, stockBuiltins);
    const expected = [await runPromise(reference.characters.rand(seed)), await runPromise(reference.characters.randLegacy(seed))];
    const native = nativeSubtleForTest();
    let failures = 2;
    vi.stubGlobal('crypto', {
      getRandomValues: crypto.getRandomValues.bind(crypto),
      subtle: {
        digest: (...args: Parameters<SubtleCrypto['digest']>) => (
          failures-- > 0 ? Promise.reject(new Error('transient digest failure')) : native.digest(...args)
        ),
      },
    });
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const onDigestFailure = vi.fn();
    const runtime = createWorkshopContentRuntime(onDigestFailure);
    runtime.replaceContent(content, workshopOrigin, stockBuiltins);

    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
    await expect(runPromise(runtime.characters.randLegacy(seed))).resolves.toBeNull();
    expect([await runPromise(runtime.characters.rand(seed)), await runPromise(runtime.characters.randLegacy(seed))]).toEqual(expected);
    // A refused digest is an expected platform answer, not a bug; its owner still hears of each.
    expect(onDigestFailure).toHaveBeenCalledTimes(2);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports a defect in the selection and still answers null', async () => {
    // A digest with no bytes leaves the ranking nothing to read: `getUint32` throws.
    vi.stubGlobal('crypto', {
      getRandomValues: crypto.getRandomValues.bind(crypto),
      subtle: { digest: () => Promise.resolve(new ArrayBuffer(0)) },
    });
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const runtime = createWorkshopContentRuntime();
    runtime.replaceContent([installed('青禾', 'entry-a'), installed('林雪', 'entry-b')], workshopOrigin, stockBuiltins);

    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.any(RangeError));
  });
  it('keeps random Character results deterministic and excludes Worldbooks', async () => {
    const first = createWorkshopContentRuntime();
    first.replaceContent([
      installed('乙', 'entry-b'),
      installed('甲', 'entry-a'),
      installed('甲', 'entry-c'),
      installed('不参与随机的世界书', 'entry-worldbook', 'worldbook'),
    ], workshopOrigin, stockBuiltins);
    const firstTuple = await runPromise(first.characters.randLegacy(seed));
    const firstSingle = await runPromise(first.characters.rand(seed));

    const second = createWorkshopContentRuntime();
    second.replaceContent([
      installed('甲', 'entry-a'),
      installed('乙', 'entry-b'),
    ], workshopOrigin, stockBuiltins);
    const reorderedSeed = {
      turn: seed.turn,
      chatId: seed.chatId,
      coreVersion: seed.coreVersion,
    };
    const secondSingle = await runPromise(second.characters.rand(reorderedSeed));
    const secondTuple = await runPromise(second.characters.randLegacy(reorderedSeed));

    expect(firstTuple).toEqual(secondTuple);
    expect(firstSingle).toBe(secondSingle);
    expect(firstTuple).toHaveLength(8);
    expect(new Set(firstTuple).size).toBe(8);
  });

  it('fails closed for unknown cores and malformed seeds', async () => {
    const runtime = createWorkshopContentRuntime();

    await expect(runPromise(runtime.characters.randLegacy({
      ...seed,
      coreVersion: '9.9.9',
    }))).resolves.toBeNull();
    await expect(runPromise(runtime.characters.rand({
      ...seed,
      turn: -1,
    }))).resolves.toBeNull();
    await expect(runPromise(runtime.characters.randLegacy({
      ...seed,
      chatId: '',
    }))).resolves.toBeNull();
  });

  it('publishes bundled replacement images without adding new draw candidates', async () => {
    const runtime = createWorkshopContentRuntime();
    const displayName = '人物详情：桃幽';
    const images = [{ url: 'https://images.example/portrait.webp', theme: 'default', tags: [] }];
    const snapshot = runtime.replaceContent([], workshopOrigin, new Map([[293, {
      primaryKeys: ['桃幽'], replacementImages: { displayName, images, kind: 'character' },
    }]]));
    expect(snapshot.images).toMatchObject({ status: 'available', value: { data: { entities: { [displayName]: { images } } } } });
    expect(await runPromise(runtime.characters.randLegacy({ ...seed, coreVersion: '5.7.0' }))).not.toContain(displayName);
    expect(runtime.replaceContent([], workshopOrigin).images).toEqual({ status: 'empty' });
  });

  it('publishes entries and images in one content snapshot', () => {
    const runtime = createWorkshopContentRuntime();
    const empty = runtime.replaceContent([], workshopOrigin, stockBuiltins);
    expect(empty.entries.data.entries).toEqual([]);
    expect(empty.images).toEqual({ status: 'empty' });

    const snapshot = runtime.replaceContent([{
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
    }], workshopOrigin, stockBuiltins);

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

    expect(snapshot.entries.data.entries).toHaveLength(3);
    expect(snapshot.entries.data.entries.every(
      (entry) => entry.packageDisplayName === '雪境奇谭',
    )).toBe(true);
    expect(snapshot.entries.data.entries.every((entry) => (
      !('href' in entry) && !('embedHref' in entry)
    ))).toBe(true);

    runtime.clear();
    expect(runtime.replaceContent([], workshopOrigin, stockBuiltins).images)
      .toEqual({ status: 'empty' });
  });

  it('reuses unchanged projections and retains an entry revision across image-only changes', () => {
    const runtime = createWorkshopContentRuntime();
    const entity = installed('林雪', 'entry-cache');
    const first = runtime.replaceContent([entity], workshopOrigin, stockBuiltins);
    const unchanged = runtime.replaceContent(
      [entity],
      workshopOrigin,
      stockBuiltins,
    );

    expect(unchanged).toBe(first);
    expect(unchanged.entries).toBe(first.entries);

    runtime.clear();
    const restored = runtime.replaceContent([entity], workshopOrigin, stockBuiltins);
    expect(restored).toBe(first);

    const imageChanged = runtime.replaceContent([{
      ...entity,
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins);
    expect(imageChanged).not.toBe(first);
    expect(imageChanged.entries).toBe(first.entries);
    expect(imageChanged.entries.data.revision).toBe(
      first.entries.data.revision,
    );
    expect(imageChanged.images.status).toBe('available');

    const packageDisplayNameChanged = runtime.replaceContent([{
      ...entity,
      packageDisplayName: '雪境奇谭·新篇',
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins);
    expect(packageDisplayNameChanged.entries).not.toBe(first.entries);
    expect(packageDisplayNameChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
    expect(packageDisplayNameChanged.entries.data.entries[0]
      ?.packageDisplayName).toBe('雪境奇谭·新篇');

    const primaryKeysChanged = runtime.replaceContent([{
      ...entity,
      primaryKeys: ['雪姬'],
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins);
    expect(primaryKeysChanged.entries).not.toBe(first.entries);
    expect(primaryKeysChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
    expect(primaryKeysChanged.entries.data.entries[0]?.primaryKeys)
      .toEqual(['雪姬']);
    expect(runtime.replaceContent([{
      ...entity,
      primaryKeys: ['雪姬'],
      images: [{
        url: 'https://images.example/cache.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins)).toBe(primaryKeysChanged);

    const originChanged = runtime.replaceContent(
      [entity],
      'https://workshop-alt.example.com',
      stockBuiltins,
    );
    expect(originChanged.entries).not.toBe(first.entries);
    expect(originChanged.entries.data.revision).not.toBe(
      first.entries.data.revision,
    );
  });

  it('refreshes draw eligibility without publishing private metadata or bumping either index', async () => {
    const runtime = createWorkshopContentRuntime();
    const entity = installed('林雪', 'private-switch');
    const first = runtime.replaceContent([entity], workshopOrigin);
    const second = runtime.replaceContent([{
      ...entity, uid: 8, injection: { automaticEncounters: false, beautyRankings: false },
    }], workshopOrigin);
    expect(second).toBe(first);
    expect(second.entries.data.entries[0]).not.toHaveProperty('worldbookName');
    expect(second.entries.data.entries[0]).not.toHaveProperty('uid');
    await expect(runPromise(runtime.characters.rand(seed))).resolves.toBeNull();
  });

  it('isolates image ambiguity from valid entries and random candidates', async () => {
    const runtime = createWorkshopContentRuntime();
    runtime.replaceContent([{
      ...installed('原角色', 'entry-original'),
      images: [{
        url: 'https://images.example/original.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins);

    const ambiguous = runtime.replaceContent([{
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
    }], workshopOrigin, stockBuiltins);

    expect(ambiguous.images).toMatchObject({ status: 'invalid', error: { reason: 'entity-type-ambiguous' } });
    expect(ambiguous.entries.data.entries).toHaveLength(2);
    const ambiguousSeed = await findInstalledSeed(
      runtime,
      '同名实体',
    );
    expect((await runPromise(runtime.characters.randLegacy(ambiguousSeed)))?.includes(
      '同名实体',
    )).toBe(true);

    const imageSparseAmbiguity = runtime.replaceContent([{
      ...installed('另一同名实体', 'entry-character-without-image'),
    }, {
      ...installed('另一同名实体', 'entry-worldbook-with-image', 'worldbook'),
      images: [{
        url: 'https://images.example/sect-only.webp',
        theme: 'default',
        tags: [],
      }],
    }], workshopOrigin, stockBuiltins);
    expect(imageSparseAmbiguity.images).toMatchObject({ status: 'invalid', error: { reason: 'entity-type-ambiguous' } });
    expect(imageSparseAmbiguity.entries.data.entries).toHaveLength(2);
  });
});

describe('Workshop Tavern scan terms', () => {
  // Authored keys of the 5.4.2 entries whose pool name is not one of their keys.
  it.each([
    [151, '侯小妹', ['候小妹'], '候小妹', 0],
    [290, '卡斯蒂利亚·哈布斯堡', ['卡斯蒂利亚_哈布斯堡'], '卡斯蒂利亚_哈布斯堡', 1],
    // 万魂殿 and 聚魂瓶 key other entries; scanning them would activate those too.
    [72, '噬魂', ['噬魂长老', '万魂殿长老', '《噬魂大法》', '聚魂瓶', '万魂殿'], '噬魂长老', 1],
  ] as const)('scans an authored key of builtin uid %s next to its pool name', (uid, name, keys, key, slot) => {
    const names = Array<string>(slot + 1).fill(name);
    const runtime = createWorkshopContentRuntime();

    runtime.replaceContent([], workshopOrigin, new Map([[uid, { primaryKeys: keys }]]));
    expect(runtime.scanTerms(names, [slot], '5.4.2')).toEqual([name, key]);

    // The keys follow the entry: a disabled entry or cleared content adds none.
    runtime.replaceContent([], workshopOrigin);
    expect(runtime.scanTerms(names, [slot], '5.4.2')).toEqual([name]);
    runtime.replaceContent([], workshopOrigin, new Map([[uid, { primaryKeys: keys }]]));
    runtime.clear();
    expect(runtime.scanTerms(names, [slot], '5.4.2')).toEqual([name]);
  });

  it('scans only the name when it is one of its entry keys', () => {
    const runtime = createWorkshopContentRuntime();
    // 5.4.2 uid 82: the other keys name a sect, a palace and techniques.
    const keys = ['苏媚', '苏贵妃', '合欢宗暗子', '瑶光殿'];

    runtime.replaceContent([], workshopOrigin, new Map([[82, { primaryKeys: keys }]]));

    expect(runtime.scanTerms(['苏媚'], [0], '5.4.2')).toEqual(['苏媚']);
  });

  it('scans an authored key of an installed Character whose keys omit its display name', () => {
    const runtime = createWorkshopContentRuntime();
    const character = {
      ...installed('雪姬', 'entry-snow-princess'),
      primaryKeys: ['冰雪公主', '风雪城'],
    };
    const named = {
      ...installed('霜华', 'entry-frost'),
      primaryKeys: ['霜华', '风雪城'],
    };
    // Only Characters supply candidates; a Worldbook entry of the same name does not.
    const lore = { ...installed('雪姬', 'entry-lore', 'worldbook'), primaryKeys: ['雪原'] };

    runtime.replaceContent([character, named, lore], workshopOrigin);

    expect(runtime.scanTerms(['雪姬', '霜华'], [0, 1], '5.4.2')).toEqual(['雪姬', '冰雪公主', '霜华']);
    expect(runtime.characterEntries(['雪姬'])).toMatchObject([
      { displayName: '雪姬', worldbookName: character.worldbookName, uid: character.uid },
    ]);
  });

  it('keeps only keys written as text and each term once', () => {
    const runtime = createWorkshopContentRuntime();
    const withPatterns = {
      ...installed('剑修', 'entry-sword'),
      primaryKeys: ['/剑.*/i', '  ', '问剑'],
    };
    const patternsOnly = {
      ...installed('刀客', 'entry-blade'),
      primaryKeys: ['/刀.*/'],
    };

    runtime.replaceContent([withPatterns, patternsOnly], workshopOrigin);

    expect(runtime.scanTerms(['剑修', '剑修', '刀客'], [0, 1, 2], '5.4.2')).toEqual(['剑修', '问剑', '刀客']);
  });
});
