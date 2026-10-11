import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';
import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';

import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { decodeReleaseDocumentWire } from './release-document';
import {
  releaseDocumentMatchesEntryQuery,
  consumerReleaseAssetPageCodec,
  consumerReleaseContentCodec,
  consumerReleaseEntryDetailPageCodec,
  consumerReleaseEntryPageCodec,
  consumerReleaseReadmePageCodec,
  consumerReleaseStyleDetailPageCodec,
  consumerReleaseStylePageCodec,
  projectConsumerReleaseAssetPage,
  projectConsumerReleaseContent,
  projectConsumerReleaseEntryDetailPage,
  projectConsumerReleaseEntryPage,
  projectConsumerReleaseReadmePage,
  projectConsumerReleaseStyleDetailPage,
  projectConsumerReleaseStylePage,
} from './release-document-presentation';
import { assertReleaseDocumentMatchesIndexReleaseV1 } from './snapshot-verification';
import { registryAvailablePackageSchemaV1, registryAvailablePackageSchemaV2 } from './snapshot-index';

const packageId = 'dlc:daoyuan.presentation';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const version = '1.0.0';
const contentBaseUrl = 'https://workshop-content.example/';
const artifactSha256 = 'a'.repeat(64);

const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const assetId = (ordinal: number) => (
  `asset_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const assetSha = (ordinal: number) => ordinal.toString(16).padStart(64, '0');

function fixture(availability: 'available' | 'yanked' = 'available') {
  const entryIds = Array.from({ length: 81 }, (_, index) => entryId(index + 10));
  const assets = Object.fromEntries(Array.from({ length: 51 }, (_, index) => {
    const ordinal = index + 10;
    const sha256 = assetSha(ordinal);
    return [assetId(ordinal), {
      label: `Asset ${ordinal}`,
      path: `assets/image-${ordinal}.webp`,
      pathname:
        `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`,
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${sha256}`,
      sha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    }];
  }));
  const dependencies = Object.fromEntries([
    ['daoyuan.core', '>=5.2.0 <6.0.0'],
    ...Array.from({ length: 50 }, (_, index) => [
      `dlc:daoyuan.dependency_${String(index).padStart(2, '0')}`,
      '^1.0.0',
    ]),
  ]);
  const document = decodeReleaseDocumentWire({
    schemaVersion: 1,
    package: {
      type: 'dlc',
      id: packageId,
      name: 'daoyuan.presentation',
      version,
      displayName: 'Presentation release',
    },
    summary: 'Bounded consumer presentation',
    tags: ['story', 'visual'],
    artifact: {
      sha256: artifactSha256,
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    dependencies,
    conflicts: {},
    entries: Object.fromEntries(entryIds.map((currentEntryId) => [
      currentEntryId,
      {
        type: 'regex',
        defaultEnabled: true,
        content: {
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: 'Presentation release',
          disabled: false,
          runOnEdit: false,
          findRegex: 'presentation',
          trimStrings: [],
          replaceString: 'bounded',
          placement: [1],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    ])),
    ordering: {
      worldbookOrder: [],
      regexOrder: entryIds,
      styleOrder: [],
    },
    readme: ['Complete introduction', '界'.repeat(70_000), 'Private tail'].join('\n\n'),
    styles: {},
    assets,
  });
  const commonRelease = {
    version,
    availability,
    displayName: document.package.displayName,
    summary: document.summary,
    tags: document.tags,
    publishedAt: '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: Object.keys(document.dependencies).length,
      conflicts: 0,
      worldbookEntries: 0,
      characterEntries: 0,
      regexEntries: entryIds.length,
      styles: 0,
      assets: Object.keys(assets).length,
    },
    dependencies,
    conflicts: {},
    thumbnail: null,
    artifact: document.artifact,
    releaseDocument: {
      pathname: `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: 'b'.repeat(64),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
  } as const;
  const workshopPackage = registryAvailablePackageSchemaV1.parse({
    packageId,
    type: 'dlc',
    availability: 'available',
    publisher: null,
    releases: [commonRelease],
  });
  return { document, workshopPackage };
}

function collectKeys(input: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(input)) {
    input.forEach((value) => collectKeys(value, keys));
    return keys;
  }
  if (typeof input !== 'object' || input === null) return keys;
  Object.entries(input).forEach(([key, value]) => {
    keys.add(key);
    collectKeys(value, keys);
  });
  return keys;
}

function worldbookContent(id: number, content: string) {
  return {
    id,
    keys: ['道源', 'Tavern'],
    secondary_keys: ['secondary scope'],
    comment: `Worldbook ${id}`,
    content,
    constant: false,
    selective: true,
    insertion_order: 100,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: true,
      match_character_personality: false,
      match_character_depth_prompt: true,
      match_scenario: false,
      match_creator_notes: false,
      triggers: ['normal' as const, 'continue' as const],
      ignore_budget: false,
    },
  };
}

describe('consumer ReleaseDocument presentation', () => {
  it('cross-checks one exact release and returns only bounded presentation fields', () => {
    const current = fixture();
    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage.releases[0],
      current.document,
    );

    expect(projection.readme).toMatchObject({
      preview: 'Complete introduction',
      truncated: true,
    });
    expect(projection.entries).toMatchObject({ totalCount: 81, truncated: true });
    expect(projection.entries.items).toHaveLength(80);
    expect(projection.assets).toMatchObject({ totalCount: 51, truncated: true });
    expect(projection.assets.items).toHaveLength(50);
    expect(projection.styles).toEqual({
      items: [],
      totalCount: 0,
      truncated: false,
    });
    expect(projection.relations).toMatchObject({ totalCount: 51, truncated: true });
    expect(
      projection.relations.dependencies.length + projection.relations.conflicts.length,
    ).toBe(50);

    const keys = collectKeys(consumerReleaseContentCodec.encode(projection));
    expect(keys).not.toContain('releaseDocument');
    expect(keys).not.toContain('pathname');
    expect(keys).not.toContain('rawUrl');
    expect(keys).not.toContain('completeArtifactUrl');
    expect(keys).not.toContain('signingKeyId');
    expect(keys).not.toContain('provider');
  });

  it('matches character labels and primary/secondary keywords without searching injected bodies', () => {
    const current = fixture();
    const id = entryId(1);
    const document = decodeReleaseDocumentWire({ ...current.document,
      entries: { [id]: { type: 'character', defaultEnabled: true, content: {
        displayName: '隐月', worldbook: worldbookContent(11, 'Invisible injected body'), images: [],
      } } },
      ordering: { ...current.document.ordering, worldbookOrder: [id], regexOrder: [] },
    });
    for (const text of ['隐月', '道源', 'TAVERN', 'secondary scope']) {
      expect(releaseDocumentMatchesEntryQuery(document, text)).toBe(true);
    }
    expect(releaseDocumentMatchesEntryQuery(document, 'Invisible injected body')).toBe(false);
    expect(releaseDocumentMatchesEntryQuery(document, '   ')).toBe(false);
  });

  it('projects entry display labels from verified content', () => {
    const current = fixture();
    const worldbookEntryId = entryId(1);
    const regexEntryId = entryId(2);
    const document = decodeReleaseDocumentWire({
      ...current.document,
      entries: {
        [worldbookEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: {
            displayName: '完整世界书',
            worldbook: worldbookContent(11, 'Worldbook body'),
            images: [],
          },
        },
        [regexEntryId]: {
          type: 'regex',
          defaultEnabled: true,
          content: {
            id: '00000000-0000-4000-8000-000000000001',
            scriptName: 'Complete regex settings',
            disabled: false,
            runOnEdit: false,
            findRegex: '/scope/gi',
            trimStrings: [],
            replaceString: 'Regex body',
            placement: [1],
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
            markdownOnly: false,
            promptOnly: false,
          },
        },
      },
      ordering: {
        ...current.document.ordering,
        worldbookOrder: [worldbookEntryId],
        regexOrder: [regexEntryId],
      },
    });
    const [release] = current.workshopPackage.releases;
    const workshopPackage = registryAvailablePackageSchemaV1.parse({
      ...current.workshopPackage,
      releases: [{
        ...release,
        counts: {
          ...release.counts,
          worldbookEntries: 1,
          regexEntries: 1,
        },
      }],
    });

    const overview = projectConsumerReleaseContent(
      contentBaseUrl,
      workshopPackage.releases[0],
      document,
    );
    expect(overview.entries.items).toEqual([
      expect.objectContaining({ entryId: worldbookEntryId, label: '完整世界书' }),
      expect.objectContaining({
        entryId: regexEntryId,
        label: 'Complete regex settings',
      }),
    ]);

    const page = projectConsumerReleaseEntryPage(
      packageId,
      version,
      document,
      0,
    );
    expect(page.items.map(({ entryId, label }) => ({ entryId, label }))).toEqual([
      { entryId: worldbookEntryId, label: '完整世界书' },
      { entryId: regexEntryId, label: 'Complete regex settings' },
    ]);
    expect(consumerReleaseEntryPageCodec.decode(
      consumerReleaseEntryPageCodec.encode(page),
    ).data).toEqual(page);
  });

  it('keeps yanked content readable without creating any install field', () => {
    const current = fixture('yanked');
    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage.releases[0],
      current.document,
    );

    expect(projection.availability).toBe('yanked');
    expect(collectKeys(projection)).not.toContain('downloadUrl');
  });

  it('pages every inventory item and only one selected entry body at a time', () => {
    const current = fixture();
    const secondEntryPage = projectConsumerReleaseEntryPage(
      packageId,
      version,
      current.document,
      80,
    );
    expect(secondEntryPage).toMatchObject({
      offset: 80,
      totalCount: 81,
      nextOffset: null,
    });
    expect(secondEntryPage.items).toEqual([
      expect.objectContaining({ entryId: entryId(90), ordinal: 80 }),
    ]);
    expect(consumerReleaseEntryPageCodec.decode(
      consumerReleaseEntryPageCodec.encode(secondEntryPage),
    ).data).toEqual(secondEntryPage);

    const secondAssetPage = projectConsumerReleaseAssetPage(
      contentBaseUrl,
      packageId,
      version,
      current.document,
      50,
    );
    expect(secondAssetPage).toMatchObject({
      offset: 50,
      totalCount: 51,
      nextOffset: null,
    });
    expect(secondAssetPage.items).toHaveLength(1);
    expect(secondAssetPage.items[0]?.url).toBe(
      `${contentBaseUrl}packages/${packageRecordId}/releases/${version}`
        + `/assets/${assetSha(60)}.webp`,
    );
    expect(collectKeys(secondAssetPage)).not.toContain('pathname');
    expect(consumerReleaseAssetPageCodec.decode(
      consumerReleaseAssetPageCodec.encode(secondAssetPage),
    ).data).toEqual(secondAssetPage);

    const detailDocument = decodeReleaseDocumentWire({
      ...current.document,
      entries: {
        ...current.document.entries,
        [entryId(10)]: {
          ...current.document.entries[entryId(10)],
          content: {
            ...current.document.entries[entryId(10)]!.content,
            replaceString: '界'.repeat(30_000),
          },
        },
      },
    });
    const detail = projectConsumerReleaseEntryDetailPage(
      contentBaseUrl,
      packageId,
      version,
      detailDocument,
      entryId(10),
      0,
    );
    expect(detail.entryId).toBe(entryId(10));
    expect(detail.presentation).toBe('source');
    if (detail.presentation !== 'source') throw new Error('Expected source presentation');
    expect(detail.kind).toBe('regex');
    expect(detail.page.nextOffset).not.toBeNull();
    expect(new TextEncoder().encode(detail.page.source).byteLength)
      .toBeLessThanOrEqual(64 * 1024);
    expect(consumerReleaseEntryDetailPageCodec.decode(
      consumerReleaseEntryDetailPageCodec.encode(detail),
    ).data).toEqual(detail);
  });

  it('pages the complete normalized CSS inventory and one selected source', () => {
    const current = fixture();
    const stylePaths = Array.from(
      { length: 81 },
      (_, index) => `assets/style-${String(index).padStart(3, '0')}.css`,
    );
    const selectedPath = stylePaths[80]!;
    const selectedSource = [
      ':root {',
      `  --private-token: "${'界'.repeat(30_000)}";`,
      '}',
    ].join('\n');
    const document = decodeReleaseDocumentWire({
      ...current.document,
      ordering: {
        ...current.document.ordering,
        styleOrder: stylePaths,
      },
      styles: Object.fromEntries(stylePaths.map((path) => [
        path,
        path === selectedPath ? selectedSource : `/* ${path} */`,
      ])),
    });

    const secondPage = projectConsumerReleaseStylePage(
      packageId,
      version,
      document,
      80,
    );
    expect(secondPage).toMatchObject({
      offset: 80,
      totalCount: 81,
      nextOffset: null,
      items: [{ path: selectedPath, ordinal: 80 }],
    });
    expect(consumerReleaseStylePageCodec.decode(
      consumerReleaseStylePageCodec.encode(secondPage),
    ).data).toEqual(secondPage);
    expect(() => consumerReleaseStylePageCodec.decode({
      schemaVersion: 1,
      data: {
        ...secondPage,
        items: secondPage.items.map((item) => ({ ...item, ordinal: 79 })),
      },
    })).toThrow();

    let offset = 0;
    let reconstructed = '';
    let pageCount = 0;
    for (;;) {
      const detail = projectConsumerReleaseStyleDetailPage(
        packageId,
        version,
        document,
        selectedPath,
        offset,
      );
      expect(detail.page.offset).toBe(offset);
      expect(new TextEncoder().encode(detail.page.source).byteLength)
        .toBeLessThanOrEqual(64 * 1024);
      expect(consumerReleaseStyleDetailPageCodec.decode(
        consumerReleaseStyleDetailPageCodec.encode(detail),
      ).data).toEqual(detail);
      reconstructed += detail.page.source;
      pageCount += 1;
      if (detail.page.nextOffset === null) break;
      expect(detail.page.nextOffset).toBe(offset + detail.page.source.length);
      offset = detail.page.nextOffset;
    }

    expect(pageCount).toBeGreaterThan(1);
    expect(reconstructed).toBe(selectedSource);
  });

  it('uses modal assets for bounded entries and source pages for oversized or Regex entries', () => {
    const current = fixture();
    const worldbookEntryId = entryId(1);
    const characterEntryId = entryId(2);
    const regexEntryId = entryId(3);
    const oversizedWorldbookEntryId = entryId(4);
    const matchingImageUrl = (
      `${contentBaseUrl}packages/${packageRecordId}/releases/${version}`
      + `/assets/${assetSha(10)}.webp`
    );
    const document = decodeReleaseDocumentWire({
      ...current.document,
      entries: {
        [worldbookEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: {
            displayName: '完整世界书',
            worldbook: worldbookContent(11, 'Worldbook injection body'),
            images: [{
              url: 'https://workshop-content.example/worldbook.webp',
              theme: 'default',
              tags: ['worldbook'],
              comment: '世界书封面',
            }],
          },
        },
        [characterEntryId]: {
          type: 'character',
          defaultEnabled: true,
          content: {
            displayName: '完整角色',
            worldbook: worldbookContent(12, 'Character injection body'),
            images: [{
              url: matchingImageUrl,
              theme: 'night',
              tags: ['character'],
            }],
          },
        },
        [regexEntryId]: {
          type: 'regex',
          defaultEnabled: true,
          content: {
            id: '00000000-0000-4000-8000-000000000001',
            scriptName: 'Complete regex settings',
            disabled: false,
            runOnEdit: true,
            findRegex: '/scope/gi',
            trimStrings: ['trim me'],
            replaceString: 'Regex injection body',
            placement: [1, 2, 5],
            substituteRegex: 2,
            minDepth: -1,
            maxDepth: 9,
            markdownOnly: true,
            promptOnly: false,
          },
        },
        [oversizedWorldbookEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: {
            displayName: '超长世界书',
            worldbook: worldbookContent(13, '界'.repeat(30_000)),
            images: [],
          },
        },
      },
      ordering: {
        ...current.document.ordering,
        worldbookOrder: [
          worldbookEntryId,
          characterEntryId,
          oversizedWorldbookEntryId,
        ],
        regexOrder: [regexEntryId],
      },
    });

    for (const selectedEntryId of [worldbookEntryId, characterEntryId]) {
      const detail = projectConsumerReleaseEntryDetailPage(
        contentBaseUrl,
        packageId,
        version,
        document,
        selectedEntryId,
        0,
      );
      expect(detail.presentation).toBe('modal');
      if (detail.presentation !== 'modal') throw new Error('Expected modal presentation');
      expect(detail.allowedImageUrls).toHaveLength(51);
      expect(detail.allowedImageUrls).toContain(matchingImageUrl);
      expect(consumerReleaseEntryDetailPageCodec.decode(
        consumerReleaseEntryDetailPageCodec.encode(detail),
      ).data).toEqual(detail);

      const decodedAsset = workshopModalAssetCodecV4.decode(detail.asset).data;
      expect(decodedAsset).toMatchObject({
        packageId,
        version,
        entryId: selectedEntryId,
        entryType: document.entries[selectedEntryId]?.type,
        document: document.entries[selectedEntryId]?.content,
      });
      if (selectedEntryId === characterEntryId) {
        expect(decodedAsset.document.images).toEqual([
          expect.objectContaining({
            url: matchingImageUrl,
            width: 64,
            height: 96,
          }),
        ]);
      }
    }

    const modalDetail = projectConsumerReleaseEntryDetailPage(
      contentBaseUrl,
      packageId,
      version,
      document,
      characterEntryId,
      0,
    );
    if (modalDetail.presentation !== 'modal') {
      throw new Error('Expected modal presentation');
    }
    expect(() => consumerReleaseEntryDetailPageCodec.encode({
      ...modalDetail,
      asset: {
        ...modalDetail.asset,
        data: {
          ...modalDetail.asset.data,
          entryId: entryId(99),
        },
      },
    })).toThrow(/Modal asset identity must match/u);

    const decodedSources = new Map<string, unknown>();
    const pageCounts = new Map<string, number>();
    for (const selectedEntryId of [oversizedWorldbookEntryId, regexEntryId]) {
      let offset = 0;
      let source = '';
      let pages = 0;
      for (;;) {
        const detail = projectConsumerReleaseEntryDetailPage(
          contentBaseUrl,
          packageId,
          version,
          document,
          selectedEntryId,
          offset,
        );
        expect(detail.presentation).toBe('source');
        if (detail.presentation !== 'source') throw new Error('Expected source presentation');
        expect(detail.kind).toBe(document.entries[selectedEntryId]?.type);
        expect(detail.page.offset).toBe(offset);
        expect(new TextEncoder().encode(detail.page.source).byteLength)
          .toBeLessThanOrEqual(64 * 1024);
        expect(consumerReleaseEntryDetailPageCodec.decode(
          consumerReleaseEntryDetailPageCodec.encode(detail),
        ).data).toEqual(detail);
        source += detail.page.source;
        pages += 1;
        if (detail.page.nextOffset === null) break;
        expect(detail.page.nextOffset).toBe(offset + detail.page.source.length);
        offset = detail.page.nextOffset;
      }
      expect(source).toMatch(/^\{\n {2}"/u);
      expect(JSON.parse(source)).toEqual(document.entries[selectedEntryId]?.content);
      decodedSources.set(selectedEntryId, JSON.parse(source));
      pageCounts.set(selectedEntryId, pages);
    }

    expect(pageCounts.get(oversizedWorldbookEntryId)).toBeGreaterThan(1);
    expect(pageCounts.get(regexEntryId)).toBe(1);
    expect(decodedSources.get(oversizedWorldbookEntryId)).toEqual(expect.objectContaining({
      displayName: '超长世界书',
      worldbook: expect.objectContaining({
        secondary_keys: ['secondary scope'],
        insertion_order: 100,
        position: 'before_char',
        extensions: expect.objectContaining({
          depth: 4,
          match_character_description: true,
          match_character_depth_prompt: true,
          triggers: ['normal', 'continue'],
        }),
      }),
      images: [],
    }));
    expect(decodedSources.get(regexEntryId)).toEqual(expect.objectContaining({
      findRegex: '/scope/gi',
      replaceString: 'Regex injection body',
      placement: [1, 2, 5],
      substituteRegex: 2,
      minDepth: -1,
      maxDepth: 9,
      markdownOnly: true,
      promptOnly: false,
    }));
  });

  it('provides bounded raw README continuation pages without a server URL', () => {
    const current = fixture();
    const overview = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage.releases[0],
      current.document,
    );
    const page = projectConsumerReleaseReadmePage(
      packageId,
      version,
      current.document,
      overview.readme.preview?.length ?? 0,
    );
    expect(page.page).toEqual(expect.objectContaining({
      offset: overview.readme.preview?.length,
      nextOffset: expect.any(Number),
    }));
    expect(collectKeys(page)).not.toContain('rawUrl');
    expect(consumerReleaseReadmePageCodec.decode(
      consumerReleaseReadmePageCodec.encode(page),
    ).data).toEqual(page);
  });

  it('keeps text cursors on Unicode scalar boundaries', () => {
    const current = fixture();
    const source = `${'a'.repeat(65_535)}🧭tail`;
    const document = decodeReleaseDocumentWire({
      ...current.document,
      readme: source,
    });

    const first = projectConsumerReleaseReadmePage(
      packageId,
      version,
      document,
      0,
    );
    expect(first.page?.nextOffset).toBe(65_535);
    expect(first.page?.source).toBe('a'.repeat(65_535));
    const second = projectConsumerReleaseReadmePage(
      packageId,
      version,
      document,
      first.page?.nextOffset ?? 0,
    );
    expect(`${first.page?.source}${second.page?.source}`).toBe(source);
    expect(second.page?.nextOffset).toBeNull();

    expect(() => projectConsumerReleaseReadmePage(
      packageId,
      version,
      document,
      65_536,
    )).toThrow();
  });

  it('rejects Index fact drift at the verification boundary and unknown future views', () => {
    const current = fixture();
    const drifted = registryAvailablePackageSchemaV1.parse({
      ...current.workshopPackage,
      releases: [{
        ...current.workshopPackage.releases[0],
        dependencies: {
          ...current.workshopPackage.releases[0].dependencies,
          'daoyuan.core': '^9.0.0',
        },
      }],
    });

    expect(() => assertReleaseDocumentMatchesIndexReleaseV1(drifted, version, current.document)).toThrow();

    const projection = projectConsumerReleaseContent(
      contentBaseUrl,
      current.workshopPackage.releases[0],
      current.document,
    );
    const encoded = consumerReleaseContentCodec.encode(projection);
    expect(consumerReleaseContentCodec.decode(encoded).data).toEqual(projection);
    const sameVersionBeforeStyles = Object.fromEntries(
      Object.entries(projection).filter(([key]) => key !== 'styles'),
    );
    expect(consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: sameVersionBeforeStyles,
    }).data.styles).toEqual({
      items: [],
      totalCount: 0,
      truncated: false,
    });
    expect(() => consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: {
        ...projection,
        styles: {
          items: [{
            path: 'assets/tampered.css',
            ordinal: 1,
            byteLength: 0,
          }],
          totalCount: 1,
          truncated: false,
        },
      },
    })).toThrow();
    expect(consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: { ...projection, optionalFutureField: 'ignored' },
    }).data).toEqual(projection);
    expect(() => consumerReleaseContentCodec.decode({
      schemaVersion: 2,
      data: projection,
    })).toThrow();

    const excessiveAstPreview = 'block\n\n'.repeat(3_000);
    expect(() => consumerReleaseContentCodec.decode({
      schemaVersion: 1,
      data: {
        ...projection,
        readme: {
          ...projection.readme,
          preview: excessiveAstPreview,
          totalByteLength: new TextEncoder().encode(excessiveAstPreview).byteLength,
          truncated: false,
        },
      },
    })).toThrow();
  });

  it('reads the shipped consumer presentation bytes frozen at the release reader', () => {
    // Frozen bytes of the e693288 browser presentation writers. Every lineage
    // is single-version; the frozen content omits the post-release optional
    // openingPresets summary so legacy bytes keep projecting no presets.
    const frozenAssetJson = '{"assetId":"asset_018f0000-0000-7000-8000-000000000022","label":"Frozen asset","path":"assets/frozen.webp","blobId":"sha256:abababababababababababababababababababababababababababababababab","sha256":"abababababababababababababababababababababababababababababababab","mimeType":"image/webp","width":64,"height":96,"byteLength":1024,"url":"https://workshop-content.example/packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/assets/abababababababababababababababababababababababababababababababab.webp"}';

    const content = decodeFrozenBytes(
      consumerReleaseContentCodec,
      `{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","availability":"available","readme":{"preview":"# Frozen","totalByteLength":8,"truncated":false,"allowedImageUrls":[]},"entries":{"items":[{"entryId":"entry_018f0000-0000-7000-8000-000000000021","kind":"worldbook","ordinal":0,"defaultEnabled":true,"label":"Frozen entry"}],"totalCount":1,"truncated":false},"assets":{"items":[${frozenAssetJson}],"totalCount":1,"truncated":false},"styles":{"items":[{"path":"assets/frozen.css","ordinal":0,"byteLength":32}],"totalCount":1,"truncated":false},"relations":{"dependencies":[{"targetId":"daoyuan.core","range":"^5.2.0"}],"conflicts":[],"totalCount":1,"truncated":false}}}`,
    );
    expect(content.data.entries.items).toEqual([
      expect.objectContaining({ entryId: 'entry_018f0000-0000-7000-8000-000000000021', label: 'Frozen entry' }),
    ]);
    expect(content.data.styles).toEqual({
      items: [{ path: 'assets/frozen.css', ordinal: 0, byteLength: 32 }],
      totalCount: 1,
      truncated: false,
    });
    expect(content.data.relations).toMatchObject({ totalCount: 1, truncated: false });
    expect(content.data.openingPresets).toBeUndefined();

    const entryPage = decodeFrozenBytes(
      consumerReleaseEntryPageCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","offset":0,"items":[{"entryId":"entry_018f0000-0000-7000-8000-000000000021","kind":"regex","ordinal":0,"defaultEnabled":true,"label":"Frozen regex"}],"totalCount":1,"nextOffset":null}}',
    );
    expect(entryPage.data.items).toEqual([
      expect.objectContaining({ entryId: 'entry_018f0000-0000-7000-8000-000000000021', label: 'Frozen regex' }),
    ]);
    expect(entryPage.data.nextOffset).toBeNull();

    const assetPage = decodeFrozenBytes(
      consumerReleaseAssetPageCodec,
      `{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","offset":0,"items":[${frozenAssetJson}],"totalCount":1,"nextOffset":null}}`,
    );
    expect(assetPage.data.items).toHaveLength(1);
    expect(assetPage.data.items[0]!.url).toBe(
      'https://workshop-content.example/packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/assets/abababababababababababababababababababababababababababababababab.webp',
    );

    const stylePage = decodeFrozenBytes(
      consumerReleaseStylePageCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","offset":0,"items":[{"path":"assets/frozen.css","ordinal":0,"byteLength":32}],"totalCount":1,"nextOffset":null}}',
    );
    expect(stylePage.data.items).toEqual([
      { path: 'assets/frozen.css', ordinal: 0, byteLength: 32 },
    ]);

    expect(decodeFrozenBytes(
      consumerReleaseReadmePageCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","page":{"offset":0,"source":"# Frozen","totalLength":8,"totalByteLength":8,"nextOffset":null}}}',
    ).data.page).toEqual({
      offset: 0,
      source: '# Frozen',
      totalLength: 8,
      totalByteLength: 8,
      nextOffset: null,
    });

    const entryDetail = decodeFrozenBytes(
      consumerReleaseEntryDetailPageCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","entryId":"entry_018f0000-0000-7000-8000-000000000021","presentation":"source","kind":"regex","page":{"offset":0,"source":"find=>x","totalLength":7,"totalByteLength":7,"nextOffset":null}}}',
    );
    if (entryDetail.data.presentation !== 'source') throw new Error('Expected source presentation');
    expect(entryDetail.data.entryId).toBe('entry_018f0000-0000-7000-8000-000000000021');
    expect(entryDetail.data.kind).toBe('regex');
    expect(entryDetail.data.page.totalLength).toBe(7);

    expect(decodeFrozenBytes(
      consumerReleaseStyleDetailPageCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.presentation","version":"1.0.0","path":"assets/frozen.css","page":{"offset":0,"source":":root{}","totalLength":7,"totalByteLength":7,"nextOffset":null}}}',
    ).data.page).toMatchObject({ offset: 0, totalLength: 7, nextOffset: null });

    expect(consumerReleaseEntryPageCodec.safeDecode({
      schemaVersion: 2,
      data: {
        packageId: 'dlc:daoyuan.presentation',
        version: '1.0.0',
        offset: 0,
        items: [],
        totalCount: 1,
        nextOffset: null,
      },
    }).success).toBe(false);
  });
});


describe('opening preset consumer projection', () => {
  it('preserves preset order, defers bodies, and distinguishes colliding runtime IDs', () => {
    const { document, workshopPackage } = fixture();
    const sharedId = document.ordering.regexOrder[0]!;
    const otherId = entryId(999);
    document.openingPresets = {
      [sharedId]: { displayName: '狐族开局', scope: 'complete', values: { mode: 'simple', protagonist: { name: '小琳狐' }, opening: { kind: 'generated', scene: '失忆后在山中醒来。' } } },
      [otherId]: { displayName: '旧友', scope: 'partial', values: { companion: { name: '妞妞' } } },
    };
    document.ordering.openingPresetOrder = [otherId, sharedId];
    const currentPackage = registryAvailablePackageSchemaV2.parse({
      ...workshopPackage,
      releases: workshopPackage.releases.map((release) => ({ ...release, counts: { ...release.counts, openingPresets: 2 } })),
    });
    const overview = projectConsumerReleaseContent(contentBaseUrl, currentPackage.releases[0], document);
    expect(overview.openingPresets).toEqual([
      { entryId: otherId, displayName: '旧友', scope: 'partial' },
      { entryId: sharedId, displayName: '狐族开局', scope: 'complete' },
    ]);
    expect(JSON.stringify(overview)).not.toContain('失忆后');
    const detail = projectConsumerReleaseEntryDetailPage(contentBaseUrl, packageId, version, document, sharedId, 0, 'opening-presets');
    expect(detail).toMatchObject({ presentation: 'opening-preset', preset: document.openingPresets[sharedId] });
    expect(consumerReleaseEntryDetailPageCodec.decode(consumerReleaseEntryDetailPageCodec.encode(detail)).data).toEqual(detail);
    expect(projectConsumerReleaseEntryDetailPage(contentBaseUrl, packageId, version, document, sharedId, 0)).toMatchObject({ presentation: 'source', kind: 'regex' });
    expect(() => projectConsumerReleaseEntryDetailPage(contentBaseUrl, packageId, version, document, entryId(998), 0, 'opening-presets')).toThrow();
    expect(() => projectConsumerReleaseEntryDetailPage(contentBaseUrl, packageId, version, document, sharedId, 1, 'opening-presets')).toThrow();
  });

  it('keeps historical v1 release documents readable without an opening section', () => {
    const { document, workshopPackage } = fixture();
    expect(projectConsumerReleaseContent(contentBaseUrl, workshopPackage.releases[0], document).openingPresets).toEqual([]);
  });
});

describe('legal release inventories and opening search', () => {
  it('presents preset-only complete and partial releases with empty runtime pages', () => {
    for (const preset of [
      { displayName: '完整开局', scope: 'complete', values: { mode: 'normal', protagonist: { name: '魏青', techniques: [{ name: '金察诀', description: '潜行侦查' }] } } },
      { displayName: '局部开局', scope: 'partial', values: { companion: { name: '妞妞', clothing: '青衣' } } },
    ]) {
      const current = fixture();
      const document = decodeReleaseDocumentWire({ ...current.document, entries: {}, openingPresets: { [entryId(999)]: preset },
        ordering: { ...current.document.ordering, worldbookOrder: [], regexOrder: [], openingPresetOrder: [entryId(999)] } });
      const release = { ...current.workshopPackage.releases[0], counts: { ...current.workshopPackage.releases[0].counts,
        worldbookEntries: 0, characterEntries: 0, regexEntries: 0, openingPresets: 1 } };
      assertReleaseDocumentMatchesIndexReleaseV1({ ...current.workshopPackage, releases: [release] }, version, document);
      const overview = projectConsumerReleaseContent(contentBaseUrl, release, document);
      expect(overview.entries).toEqual({ items: [], totalCount: 0, truncated: false });
      expect(consumerReleaseContentCodec.decode(consumerReleaseContentCodec.encode(overview)).data).toEqual(overview);
      const page = projectConsumerReleaseEntryPage(packageId, version, document, 0);
      expect(page).toMatchObject({ items: [], totalCount: 0, nextOffset: null });
      expect(consumerReleaseEntryPageCodec.decode(consumerReleaseEntryPageCodec.encode(page)).data).toEqual(page);
      expect(() => projectConsumerReleaseEntryPage(packageId, version, document, 1)).toThrow();
      expect(() => decodeReleaseDocumentWire({ ...document, openingPresets: {}, ordering: { ...document.ordering, openingPresetOrder: [] } })).toThrow();
      expect(releaseDocumentMatchesEntryQuery(document, preset.scope === 'complete' ? '潜行侦查' : '青衣')).toBe(true);
    }
  });

  it('matches preset text alongside runtime labels without searching structural fields', () => {
    const current = fixture();
    const sharedId = current.document.ordering.regexOrder[0];
    const otherId = entryId(999);
    const document = decodeReleaseDocumentWire({ ...current.document, openingPresets: {
      [sharedId]: { displayName: 'Golden Opening', scope: 'complete', values: { mode: 'hard', protagonist: {
        name: '魏青', appearance: '浅金短发', identity: '执金卫都统', realm: '合体初期', spiritRoot: '锐金灵根',
        techniques: [{ name: '金察诀', description: '潜伏追踪', type: '侦查功法', realm: '圆满', proficiency: 83 }],
        fortunes: [{ name: '暗刃侦运气', description: '破案如神' }],
      }, companions: [{ name: '旧友', backstory: '月下相逢' }], opening: { kind: 'generated', scene: '京城深夜' } } },
      [otherId]: { displayName: '青丘', scope: 'partial', values: { companion: { name: '妞妞', personality: '勇敢' }, opening: { kind: 'fixed', text: '林中晨光' } } },
    }, ordering: { ...current.document.ordering, openingPresetOrder: [sharedId, otherId] } });
    for (const query of [' GOLDEN opening ', '魏青', '浅金短发', '执金卫', '合体', '锐金', '金察诀', '潜伏追踪', '圆满', '破案', '月下', '京城', '妞妞', '林中']) {
      expect(releaseDocumentMatchesEntryQuery(document, query)).toBe(true);
    }
    const runtime = document.entries[sharedId];
    expect(runtime.type).toBe('regex');
    if (runtime.type === 'regex') expect(releaseDocumentMatchesEntryQuery(document, runtime.content.scriptName)).toBe(true);
    for (const query of [sharedId, 'protagonist', 'complete', 'hard', 'generated', '83', '不存在', ' ']) {
      expect(releaseDocumentMatchesEntryQuery(document, query)).toBe(false);
    }
  });

  it('accepts styles beyond the unrelated runtime entry cap and keeps bounded pages', () => {
    const current = fixture();
    const styles = Object.fromEntries(Array.from({ length: 4097 }, (_, i) => [`assets/s${i}.css`, '']));
    const document = decodeReleaseDocumentWire({ ...current.document, styles, ordering: { ...current.document.ordering, styleOrder: Object.keys(styles) } });
    const release = { ...current.workshopPackage.releases[0], counts: { ...current.workshopPackage.releases[0].counts, styles: 4097 } };
    assertReleaseDocumentMatchesIndexReleaseV1({ ...current.workshopPackage, releases: [release] }, version, document);
    expect(projectConsumerReleaseContent(contentBaseUrl, release, document).styles).toMatchObject({ totalCount: 4097, truncated: true });
    const page = projectConsumerReleaseStylePage(packageId, version, document, 4096);
    expect(page).toMatchObject({ totalCount: 4097, nextOffset: null, items: [{ path: 'assets/s4096.css', ordinal: 4096, byteLength: 0 }] });
    expect(consumerReleaseStylePageCodec.decode(consumerReleaseStylePageCodec.encode(page)).data).toEqual(page);
    expect(() => projectConsumerReleaseStylePage(packageId, version, document, 4098)).toThrow();
  });
});
