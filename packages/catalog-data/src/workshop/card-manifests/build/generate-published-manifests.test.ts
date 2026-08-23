import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_CATALOG_VERSIONS,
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
    componentCount: 9,
    entryCount: 279,
    cardManifestHash: 'sha256:4b538388f7da796272bcdae2223f7408b6d9b83f9681f890ea23316b540fcbec',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:4ad67c29c119a9df13a870529d36e1d852cf214306aa9376ff45ca92e925c2af',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:a9f2a2605bdd9c118fd7759d9a1b1aab538654e99a6f7ca8879d8d343fde7180',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    componentCount: 15,
    entryCount: 332,
    cardManifestHash: 'sha256:b7c4727959953a09a4b09ab685a3ea2b6c5eb7cd58961306694a10bfce725ea1',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
  '5.3.0': {
    catalogVersion: 'v53',
    componentCount: 15,
    entryCount: 345,
    cardManifestHash: 'sha256:700151fb72a5ac1193b30daf1b10e36599eb008ca75427b40ddbf72779a72833',
    sourceContentHash: 'sha256:b05ca8ec958705010c1534e82bd42b9c691e717385795584e0e734fc915f2968',
  },
} as const satisfies Record<CardManifestCoreVersion, Readonly<{
  catalogVersion: (typeof CARD_MANIFEST_CATALOG_VERSIONS)[number];
  componentCount: number;
  entryCount: number;
  cardManifestHash: `sha256:${string}`;
  sourceContentHash: `sha256:${string}`;
}>>;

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
    const latestCatalogVersion = CARD_MANIFEST_CATALOG_VERSIONS.at(-1);
    const latestCoreVersion = CARD_MANIFEST_CORE_VERSIONS.at(-1);
    expect(isPublishedCardCoreVersion(latestCatalogVersion)).toBe(false);
    expect(isPublishedCardCoreVersion(latestCoreVersion?.replace(/\.0$/u, ''))).toBe(false);
    expect(isPublishedCardCoreVersion('999.0.0')).toBe(false);
  });

  it('publishes one conflict-free exact formal name per reviewed core', () => {
    const index = buildReviewedCardManifestExactNameIndex();

    expect(index.entries.map(({ coreVersion }) => coreVersion))
      .toEqual(CARD_MANIFEST_CORE_VERSIONS);
    expect(index.entries.every(({ kind }) => kind === 'formal')).toBe(true);
    expect(new Set(index.entries.map(({ name }) => name)).size)
      .toBe(index.entries.length);
  });

  it.each(Object.entries(EXPECTED_PUBLICATIONS))(
    'loads immutable, full-coverage core %s with a locked manifest hash',
    async (coreVersion, expected) => {
      const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
      const rebuilt = buildReviewedCardManifestEnvelope(expected.catalogVersion);
      const sourceBackedEntries = snapshot.manifest.entries.filter(
        (entry) => entry.provenance === 'source-backed',
      );

      expect(snapshot.cardManifestHash).toBe(expected.cardManifestHash);
      expect(snapshot.manifest.source).toMatchObject({
        catalogVersion: expected.catalogVersion,
        aliases: [],
        contentHash: expected.sourceContentHash,
      });
      expect(snapshot.manifest.components).toHaveLength(expected.componentCount);
      expect(snapshot.manifest.entries).toHaveLength(expected.entryCount);
      expect(sourceBackedEntries.every(({ sourceBinding }) => (
        /^sha256:[0-9a-f]{64}$/u.test(
          sourceBinding.tavernObservableHash ?? '',
        )
      ))).toBe(true);
      expect(snapshot.manifest).toEqual(rebuilt.data);
      expect(Object.isFrozen(snapshot.manifest)).toBe(true);
      expect(Object.isFrozen(snapshot.manifest.entries)).toBe(true);
    },
  );

  it.each(['5.2.0', '5.3.0'] as const)(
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
