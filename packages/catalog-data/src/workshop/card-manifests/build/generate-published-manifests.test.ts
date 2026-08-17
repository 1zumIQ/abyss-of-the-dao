import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  CARD_MANIFEST_CORE_VERSIONS,
  isPublishedCardCoreVersion,
  loadPublishedCardManifestPresentationSnapshot,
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
    componentCount: 5,
    entryCount: 279,
    cardManifestHash: 'sha256:0b007af84f3b47ac33e4ea77e4705add92115af4b4fbe21cc872d000bccf6a74',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:f1477c1fcc11696cf9460346c5ff56a01fea68d800418c7e60681d03706d5d23',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:1ab9ee62d27ad927b90c43f110385091f73fac67faa75cf9941c46c3af22faa6',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    componentCount: 9,
    entryCount: 332,
    cardManifestHash: 'sha256:7224e2dbb9f1027ac7d86a77476e0e1bbe1900e9a9b3b2f805d96d6eeec519ce',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
  '5.3.0': {
    catalogVersion: 'v53',
    componentCount: 9,
    entryCount: 344,
    cardManifestHash: 'sha256:9ba4c0eb480ad506f21c234512fbfea133449b61042334e151321a5a50823f61',
    sourceContentHash: 'sha256:8fff3e9f6fb8f042df3bed17fa1fb64499a129071a66039f3f1a670468b6de6f',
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
    workshop?: Readonly<{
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
      const [snapshot, presentationSnapshot] = await Promise.all([
        loadPublishedCardManifestSnapshot(coreVersion),
        loadPublishedCardManifestPresentationSnapshot(coreVersion),
      ]);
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
      expect(presentationSnapshot.cardManifestHash).toBe(expected.cardManifestHash);
      expect(presentationSnapshot.presentation).toMatchObject({
        coreVersion,
        sourceContentHash: expected.sourceContentHash,
      });
      expect(presentationSnapshot.presentation.entries).toHaveLength(
        sourceBackedEntries.length,
      );
      expect(presentationSnapshot.presentation.entries.every((entry) => (
        entry.managementPath.length > 0
        && (entry.safePreview === null || entry.safePreview.length <= 280)
      ))).toBe(true);
      expect(presentationSnapshot.presentation.entries.some(
        ({ safePreview }) => safePreview !== null,
      )).toBe(true);
      expect(Object.isFrozen(presentationSnapshot.presentation)).toBe(true);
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
          workshop: {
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
