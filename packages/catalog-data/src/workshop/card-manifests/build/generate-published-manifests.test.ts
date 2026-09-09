import { describe, expect, it } from 'vitest';
import type { RegisteredVersionKey } from '@daoyuan/catalog/versioning';

import {
  CARD_MANIFEST_CORE_VERSIONS,
  isPublishedCardCoreVersion,
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type CardManifestCoreVersion,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/catalog-data/workshop-character-pools';

import {
  assertPublishedCardManifestModulesCurrent,
  buildReviewedCardManifestEnvelope,
  buildReviewedCardManifestExactNameIndex,
} from './generate-published-manifests';

const EXPECTED_PUBLICATIONS = {
  '4.9.0': {
    catalogVersion: 'v49',
    formalName: '《道渊》4.9版本',
    aliases: [],
    componentCount: 9,
    entryCount: 279,
    cardManifestHash: 'sha256:7618d827f62976f348f910d0485b49ab168c91d21ae014d330673b91d63d143c',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    formalName: '《道渊》v5.0',
    aliases: [],
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:810775ea5c95e49c7e2b6ec13e900795dfa8af34704c9024c1346d00cf839468',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    formalName: '《道渊》v5.1',
    aliases: [],
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:b8751d26a59aed886c6fc7dd4d85c8bce52da5e2915b93e3db88733bd659a858',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
    componentCount: 15,
    entryCount: 332,
    cardManifestHash: 'sha256:99676ef39ef004c2ce69e3a24387d7935997ee926e09728fc9ba5d20ad3ad903',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
  '5.3.0': {
    catalogVersion: 'v53',
    formalName: '《道渊》v5.3',
    aliases: ['《道渊》v5.31'],
    componentCount: 15,
    entryCount: 345,
    cardManifestHash: 'sha256:b0e572247d3465f25805ef16b275fc2fe7f027965645d522162f37a1eaeba9cd',
    sourceContentHash: 'sha256:b05ca8ec958705010c1534e82bd42b9c691e717385795584e0e734fc915f2968',
  },
  '5.4.0': {
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4',
    aliases: [],
    componentCount: 15,
    entryCount: 385,
    cardManifestHash: 'sha256:a575e760c146aafc50c06504e1d9dd40a4aa40664e0c1d910b284b13186a0a1f',
    sourceContentHash: 'sha256:836c139a96528a1f35c622d1462cc4534bce05e2c73f4b1a91bc35a5b32f9b0d',
  },
  '5.4.2': {
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4.2',
    aliases: [],
    componentCount: 15,
    entryCount: 385,
    cardManifestHash: 'sha256:fb1561a63ef483da207779a08130be49f499187ed022d17bea40315ba4dbb8ab',
    sourceContentHash: 'sha256:09cd4f80e75a6c2bd9ae45fba8df8cf8e5b0395528a09aa752798e866194d1fd',
  },
} as const satisfies Partial<Record<CardManifestCoreVersion, Readonly<{
  catalogVersion: RegisteredVersionKey;
  formalName: string;
  aliases: readonly string[];
  componentCount: number;
  entryCount: number;
  cardManifestHash: `sha256:${string}`;
  sourceContentHash: `sha256:${string}`;
}>>>;

type PromptTemplateWindow = Readonly<{
  parent: Readonly<{
    __DaoyuanWorkshopRuntime__?: Readonly<{
      characters: Readonly<{
        randLegacy(seed: Readonly<{
          coreVersion: string;
          chatId: string;
          turn: number;
        }>): Promise<readonly string[] | null>;
      }>;
    }>;
  }>;
}>;

const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (
  ...parameters: string[]
) => (
  window: PromptTemplateWindow,
  chatId: string,
  lastMessageId: number,
) => Promise<unknown>;

function executePromptTemplateReplacement(
  replaceString: string,
  window: PromptTemplateWindow,
  chatId: string,
  lastMessageId: number,
): Promise<unknown> {
  const expression = /^<%=\s*([\s\S]+?)\s*%>$/u.exec(replaceString)?.[1];
  if (!expression) {
    throw new Error('Expected one Prompt Template EJS output expression');
  }
  return new AsyncFunction(
    'window',
    'chatId',
    'lastMessageId',
    `return ${expression};`,
  )(window, chatId, lastMessageId);
}

describe('published built-in CardManifests', () => {
  it('keeps every checked-in projection synchronized with reviewed facts and source.json', () => {
    expect(assertPublishedCardManifestModulesCurrent).not.toThrow();
  });

  it('publishes all and only the configured exact core versions', () => {
    expect(publishedCardCoreVersions).toEqual(CARD_MANIFEST_CORE_VERSIONS);
    for (const coreVersion of publishedCardCoreVersions) {
      expect(isPublishedCardCoreVersion(coreVersion)).toBe(true);
    }
    const latestCoreVersion = CARD_MANIFEST_CORE_VERSIONS.at(-1);
    expect(isPublishedCardCoreVersion('v54')).toBe(false);
    expect(isPublishedCardCoreVersion(latestCoreVersion?.split('.').slice(0, 2).join('.'))).toBe(false);
    expect(isPublishedCardCoreVersion('999.0.0')).toBe(false);
  });

  it('publishes only the reviewed, conflict-free exact source names', () => {
    const index = buildReviewedCardManifestExactNameIndex();

    expect(index.entries).toEqual(expect.arrayContaining(
      Object.entries(EXPECTED_PUBLICATIONS).flatMap(([coreVersion, expected]) => [
        { name: expected.formalName, coreVersion, kind: 'formal' },
        ...expected.aliases.map((name) => ({
          name,
          coreVersion,
          kind: 'alias',
        })),
      ]),
    ));
    expect(new Set(index.entries.map(({ name }) => name)).size)
      .toBe(index.entries.length);
    expect(index.find('《道渊》v5.3')).toEqual({
      name: '《道渊》v5.3',
      coreVersion: '5.3.0',
      kind: 'formal',
    });
    expect(index.find('《道渊》v5.31')).toEqual({
      name: '《道渊》v5.31',
      coreVersion: '5.3.0',
      kind: 'alias',
    });
    expect(index.find('《道渊》v5.3.0')).toBeUndefined();
  });

  it.each(CARD_MANIFEST_CORE_VERSIONS)('loads generated core %s from its registered source', async (coreVersion) => {
    const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
    expect(snapshot.manifest).toEqual(buildReviewedCardManifestEnvelope(coreVersion).data);
  });

  it.each(Object.entries(EXPECTED_PUBLICATIONS))(
    'loads immutable, full-coverage core %s with a locked manifest hash',
    async (coreVersion, expected) => {
      const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
      const sourceBackedEntries = snapshot.manifest.entries.filter(
        (entry) => entry.provenance === 'source-backed',
      );

      expect(snapshot.cardManifestHash).toBe(expected.cardManifestHash);
      expect(snapshot.manifest.source).toMatchObject({
        catalogVersion: expected.catalogVersion,
        formalName: expected.formalName,
        aliases: expected.aliases,
        contentHash: expected.sourceContentHash,
      });
      expect(snapshot.manifest.components).toHaveLength(expected.componentCount);
      expect(snapshot.manifest.entries).toHaveLength(expected.entryCount);
      expect(sourceBackedEntries.every(({ sourceBinding }) => (
        /^sha256:[0-9a-f]{64}$/u.test(
          sourceBinding.tavernObservableHash ?? '',
        )
      ))).toBe(true);
      expect(Object.isFrozen(snapshot.manifest)).toBe(true);
      expect(Object.isFrozen(snapshot.manifest.entries)).toBe(true);
    },
  );

  it.each(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions)(
    'executes the eight generated Prompt Template replacements for core %s as one seeded tuple',
    async (coreVersion) => {
      const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
      const entriesById = new Map(
        snapshot.manifest.entries.map((entry) => [entry.entryId, entry] as const),
      );
      const replacements = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
        ({ generatedEntryId }) => {
          const entry = entriesById.get(generatedEntryId);
          if (
            !entry
            || entry.kind !== 'regex'
            || entry.provenance !== 'build-generated'
          ) {
            throw new Error(
              `Expected generated character-pool Regex ${generatedEntryId}`,
            );
          }
          return entry.tavernRegex.replaceString;
        },
      );
      const expectedTuple = Object.freeze([
        '槽位一', '槽位二', '槽位三', '槽位四',
        '槽位五', '槽位六', '槽位七', '槽位八',
      ] as const);
      const seed = {
        coreVersion,
        chatId: 'chat-fixture',
        turn: 42,
      } as const;
      const observedSeeds: Array<typeof seed> = [];
      const windowFixture: PromptTemplateWindow = {
        parent: {
          __DaoyuanWorkshopRuntime__: {
            characters: {
              randLegacy: async (observedSeed) => {
                observedSeeds.push(observedSeed as typeof seed);
                return expectedTuple;
              },
            },
          },
        },
      };

      const resolved = await Promise.all(replacements.map((replaceString) => (
        executePromptTemplateReplacement(
          replaceString,
          windowFixture,
          seed.chatId,
          seed.turn,
        )
      )));

      expect(replacements).toHaveLength(8);
      expect(resolved).toEqual(expectedTuple);
      expect(new Set(resolved).size).toBe(8);
      expect(observedSeeds).toEqual(replacements.map(() => seed));
      await expect(Promise.all(replacements.map((replaceString) => (
        executePromptTemplateReplacement(
          replaceString,
          { parent: {} },
          seed.chatId,
          seed.turn,
        )
      )))).rejects.toThrow();
    },
  );
});
