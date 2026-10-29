import { describe, expect, it } from 'vitest';
import { PRE_CLASSIFICATION_FIX } from './testing/pre-classification-fix.fixture';
import { renderPromptTemplate } from './testing/prompt-template-host';
import type { RegisteredVersionKey } from '@daoyuan/content/versioning';

import {
  cardManifestCodec,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  isPublishedCardCoreVersion,
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type CardManifestCoreVersion,
} from '@daoyuan/card-data/manifests';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/card-data/character-pools';
import {
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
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
    cardManifestHash: 'sha256:2804bab074f5714deb289c6e4b091ded779a5fc9b5320eeca4a50e5b305a99ff',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    formalName: '《道渊》v5.0',
    aliases: [],
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:e3d687eeea9ba8760f5f62232a88d69064f55d6908b02d8aed78312d41fddcc1',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    formalName: '《道渊》v5.1',
    aliases: [],
    componentCount: 10,
    entryCount: 294,
    cardManifestHash: 'sha256:68f759aef55c617c7bb0c3627888418b34752fd6d21287ba0a2ab36462db8b14',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    formalName: '《道渊》v5.2',
    aliases: [],
    componentCount: 15,
    entryCount: 332,
    cardManifestHash: 'sha256:16a82a1de1a282ecba6df189e45a6330a864552648437157803b2148cf4a170c',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
  '5.3.0': {
    catalogVersion: 'v53',
    formalName: '《道渊》v5.3',
    aliases: ['《道渊》v5.31'],
    componentCount: 15,
    entryCount: 345,
    cardManifestHash: 'sha256:8bf6edb0c68d41ec5aec0754d585d68eed2f43fd6f57e7fcfaa88d78a45f5b0c',
    sourceContentHash: 'sha256:b05ca8ec958705010c1534e82bd42b9c691e717385795584e0e734fc915f2968',
  },
  '5.4.0': {
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4',
    aliases: [],
    componentCount: 15,
    entryCount: 385,
    cardManifestHash: 'sha256:177b2ae637d8d02c0ec785e1fc932cafef4df196e5e6af87da4ccdfb30ca95c5',
    sourceContentHash: 'sha256:836c139a96528a1f35c622d1462cc4534bce05e2c73f4b1a91bc35a5b32f9b0d',
  },
  '5.4.2': {
    catalogVersion: 'v54',
    formalName: '《道渊》v5.4.2',
    aliases: [],
    componentCount: 15,
    entryCount: 385,
    cardManifestHash: 'sha256:02def0e52682ecef4da64e829dbff085836a19fe665cfa382f37456c89d7ab35',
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
      characters?: Readonly<{
        randLegacy?(seed: Readonly<{
          coreVersion: string;
          chatId: string;
          turn: number;
        }>): Promise<readonly string[] | null>;
      }>;
    }>;
  }>;
}>;

function renderReplacement(
  replaceString: string,
  window: PromptTemplateWindow,
  chatId: string,
  lastMessageId: number,
): Promise<string> {
  return renderPromptTemplate(replaceString, { window, chatId, lastMessageId });
}

describe('published built-in CardManifests', () => {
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

  it.each(CARD_MANIFEST_CORE_VERSIONS)(
    'preserves all shipped facts outside the reviewed corrections for %s',
    async (coreVersion) => {
      const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
      const historical = structuredClone(cardManifestCodec.encode(snapshot.manifest));
      const fixture = PRE_CLASSIFICATION_FIX[coreVersion];
      // Correction: generated character-pool replacements fall back to their
      // placeholder when the Runtime cannot supply a name.
      for (const entry of historical.data.entries) {
        if (entry.provenance !== 'build-generated') continue;
        const slotIndex = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(
          ({ generatedEntryId }) => generatedEntryId === entry.entryId,
        );
        const [superseded] = workshopCharacterPoolSupersededReplaceStrings(
          coreVersion,
          slotIndex,
        );
        if (superseded === undefined) throw new Error(`Unknown slot for ${entry.entryId}`);
        entry.tavernRegex.replaceString = superseded;
      }
      const movedEntryIds = new Set<string>(fixture.members.map(([entryId]) => entryId));
      for (const component of historical.data.components) {
        component.memberEntryIds = component.memberEntryIds.filter(
          (entryId) => !movedEntryIds.has(entryId),
        );
        if (component.id === 'daoyuan.worldbook.core.mvu') {
          component.description = 'MVU 变量、初始化与更新协议 Worldbook 与 Regex 条目。';
        }
        if (component.id === 'daoyuan.logic_review') {
          component.description = '约束回复合理性并隐藏内部思考内容。';
        }
      }
      for (const [entryId, componentId, position] of fixture.members) {
        const component = historical.data.components.find(({ id }) => id === componentId);
        if (!component) throw new Error(`Missing historical component ${componentId}`);
        component.memberEntryIds.splice(position, 0, entryId);
      }

      // The old signed Index embeds these original v1 bytes. Its reader must
      // retain the old grouping and exact identity, without normalizing it.
      const decoded = cardManifestCodec.decode(historical);
      expect(decoded).toEqual(historical);
      expect(await computeCardManifestHash(decoded)).toBe(fixture.hash);
      expect(snapshot.cardManifestHash).not.toBe(fixture.hash);
    },
  );

  describe.each(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions)(
    'generated Prompt Template replacements for core %s',
    (coreVersion) => {
      const seed = {
        coreVersion,
        chatId: 'chat-fixture',
        turn: 42,
      } as const;

      async function loadReplacements(): Promise<readonly string[]> {
        const snapshot = await loadPublishedCardManifestSnapshot(coreVersion);
        const entriesById = new Map(
          snapshot.manifest.entries.map((entry) => [entry.entryId, entry] as const),
        );
        return WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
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
      }

      function renderAll(
        replacements: readonly string[],
        window: PromptTemplateWindow,
      ): Promise<readonly string[]> {
        return Promise.all(replacements.map((replaceString) => (
          renderReplacement(replaceString, window, seed.chatId, seed.turn)
        )));
      }

      it('renders the eight replacements with the installed Runtime as one seeded tuple', async () => {
        const replacements = await loadReplacements();
        const expectedTuple = Object.freeze([
          '槽位一', '槽位二', '槽位三', '槽位四',
          '槽位五', '槽位六', '槽位七', '槽位八',
        ] as const);
        const observedSeeds: Array<typeof seed> = [];

        const resolved = await renderAll(replacements, {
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
        });

        expect(replacements).toHaveLength(8);
        expect(resolved).toEqual(expectedTuple);
        expect(new Set(resolved).size).toBe(8);
        expect(observedSeeds).toEqual(replacements.map(() => seed));
      });

      it.each([
        ['is absent', {}],
        ['has not mounted its characters', { __DaoyuanWorkshopRuntime__: {} }],
        ['has no selection to offer', {
          __DaoyuanWorkshopRuntime__: {
            characters: { randLegacy: async () => null },
          },
        }],
      ] as const)('keeps each slot placeholder in the prompt when the Runtime %s', async (_, parent) => {
        const replacements = await loadReplacements();

        await expect(renderAll(replacements, { parent })).resolves.toEqual(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
            ({ slot }) => `[${slot}]`,
          ),
        );
      });
    },
  );
});
