import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@/modules/dymod/domain';
import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  publicationBuildCodec,
  publicationBuildPlanCodec,
  publicationObjectLedgerDataSchemaV2,
  publicationObjectUrl,
  releaseArtifactPathname,
  releaseAssetPathname,
  type FrozenPublicationPlanV2,
} from '@/modules/publication/domain';
import {
  workshopRegistryPublicationBusinessPort,
  type PublicationFinalizationRead,
} from '@/modules/publication/server';
import {
  encodeRegistryCanonicalJson,
  releaseDocumentWireSchemaV2,
} from '@/modules/registry/domain';

import {
  RegistryReleaseDocumentProjectionError,
  projectReleaseDocumentWireV2,
} from './release-document-projector';

const ids = Object.freeze({
  releasePublication: '01890d57-02d8-7cc1-98a1-123456789a01',
  approval: '01890d57-02d8-7cc1-98a1-123456789a02',
  submission: '01890d57-02d8-7cc1-98a1-123456789a03',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a04',
  workItem: '01890d57-02d8-7cc1-98a1-123456789a05',
  snapshot: '01890d57-02d8-7cc1-98a1-123456789a06',
  validationRun: '01890d57-02d8-7cc1-98a1-123456789a07',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a08',
  assetObjectA: '01890d57-02d8-7cc1-98a1-123456789a09',
  assetObjectB: '01890d57-02d8-7cc1-98a1-123456789a0a',
  artifactObject: '01890d57-02d8-7cc1-98a1-123456789a0b',
  build: '01890d57-02d8-7cc1-98a1-123456789a0c',
  release: '01890d57-02d8-7cc1-98a1-123456789a0d',
  privateObjectA: '01890d57-02d8-7cc1-98a1-123456789a0e',
  privateObjectB: '01890d57-02d8-7cc1-98a1-123456789a0f',
});

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const packageName = `${publisherId}.snow`;
const version = '1.0.0';
const publicOrigin = 'https://workshop-assets.example';
const worldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a11';
const characterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a12';
const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';
const snowAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a14';
const nightAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a15';
const snowHash = '1'.repeat(64);
const nightHash = '2'.repeat(64);
const artifactHash = '3'.repeat(64);
const inventoryHash = '4'.repeat(64);
const times = Object.freeze({
  frozen: '2026-07-20T00:00:00.000Z',
  written: '2026-07-20T00:01:00.000Z',
  verified: '2026-07-20T00:02:00.000Z',
  built: '2026-07-20T00:03:00.000Z',
});

function canonicalIdentity(value: unknown) {
  const canonicalJson = requireCanonicalJson(value);
  return Object.freeze({
    hash: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    bytes: Buffer.byteLength(canonicalJson, 'utf8'),
  });
}

function worldbook(id: number, enabled: boolean) {
  return {
    id,
    keys: ['snow'],
    secondary_keys: [],
    comment: 'Snow',
    content: 'Snow falls over DaoYuan.',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: id,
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
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function normalizedAsset(
  assetId: string,
  label: string,
  path: string,
  sha256: string,
  privateObjectId: string,
) {
  return {
    assetId,
    label,
    path,
    source: {
      kind: 'draft_private' as const,
      environment: 'preview' as const,
      privateObjectId,
      normalizerVersion: 'sharp-static-lossless-webp-v2' as const,
      blobId: `sha256:${sha256}` as const,
      sha256,
      mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
      width: 64,
      height: 96,
      byteLength: 128,
    },
  };
}

function contentFixture(): PublicationFinalizationRead['submissionContent']['data'] {
  const snow = normalizedAsset(
    snowAssetId,
    'Snow',
    'assets/snow.webp',
    snowHash,
    ids.privateObjectA,
  );
  const night = normalizedAsset(
    nightAssetId,
    'Night snow',
    'assets/night.webp',
    nightHash,
    ids.privateObjectB,
  );
  return {
    package: {
      type: 'mod',
      id: packageId,
      name: packageName,
      version,
      displayName: 'Snow Pack',
      publisherId,
    },
    summary: 'A complete snow package',
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: { 'daoyuan.future.component': '^1.0.0' },
    entries: {
      [worldbookEntryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow Worldbook',
          worldbook: worldbook(1, true),
          images: [{
            assetId: snowAssetId,
            theme: 'default',
            tags: ['snow', 'worldbook'],
            comment: 'Worldbook cover',
          }],
        },
      },
      [characterEntryId]: {
        type: 'character',
        content: {
          displayName: 'Snow Character',
          worldbook: worldbook(2, false),
          images: [{
            assetId: nightAssetId,
            theme: 'night',
            tags: ['snow', 'character'],
            comment: 'Night portrait',
          }],
        },
      },
      [regexEntryId]: {
        type: 'regex',
        content: {
          id: '550e8400-e29b-41d4-a716-446655440000',
          scriptName: 'Normalize snow',
          disabled: true,
          runOnEdit: false,
          findRegex: 'snow',
          trimStrings: [],
          replaceString: 'Snow',
          placement: [1, 2],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    },
    ordering: {
      worldbookOrder: [worldbookEntryId, characterEntryId],
      regexOrder: [regexEntryId],
      styleOrder: ['assets/theme.css'],
    },
    readme: '# Snow Pack\n\nA complete immutable release.',
    styles: { 'assets/theme.css': '.snow { color: white; }\n' },
    assets: {
      [snowAssetId]: {
        label: snow.label,
        path: snow.path,
        blobId: snow.source.blobId,
        source: snow.source,
      },
      [nightAssetId]: {
        label: night.label,
        path: night.path,
        blobId: night.source.blobId,
        source: night.source,
      },
    },
  };
}

function verifiedAssetLedger(
  objectId: string,
  ordinal: number,
  assetId: string,
  sha256: string,
): PublicationFinalizationRead['assets'][number] {
  const pathname = releaseAssetPathname(ids.packageRecord, version, sha256);
  const url = publicationObjectUrl(publicOrigin, pathname);
  const parsed = publicationObjectLedgerDataSchemaV2.parse({
    objectId,
    releasePublicationId: ids.releasePublication,
    ordinal,
    buildPlanHash: fixtureBuildPlanHash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: ids.packageRecord, packageId, version },
    environment: 'preview',
    store: 'public',
    storeIdentity: 'workshop-preview-blob-public',
    publicOrigin,
    pathname,
    object: {
      kind: 'asset',
      assetId,
      normalizerVersion: 'sharp-static-lossless-webp-v2',
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
      width: 64,
      height: 96,
      byteLength: 128,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
    status: 'verified',
    destination: {
      store: 'public',
      url,
      downloadUrl: `${url}?download=1`,
      etag: `etag-${assetId}`,
      contentType: PUBLICATION_ASSET_CONTENT_TYPE,
    },
    createdAt: times.frozen,
    updatedAt: times.verified,
    writtenAt: times.written,
    verifiedAt: times.verified,
  });
  if (parsed.status !== 'verified' || parsed.object.kind !== 'asset') {
    throw new Error('Expected a verified asset fixture');
  }
  return parsed as PublicationFinalizationRead['assets'][number];
}

function verifiedArtifactLedger(): PublicationFinalizationRead['artifact'] {
  const pathname = releaseArtifactPathname(ids.packageRecord, version);
  const url = `https://private-workshop-store.example/${pathname}`;
  const parsed = publicationObjectLedgerDataSchemaV2.parse({
    objectId: ids.artifactObject,
    releasePublicationId: ids.releasePublication,
    ordinal: 2,
    buildPlanHash: fixtureBuildPlanHash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: ids.packageRecord, packageId, version },
    environment: 'preview',
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    publicOrigin,
    pathname,
    object: {
      kind: 'artifact',
      sha256: artifactHash,
      byteLength: 8_192,
    },
    status: 'verified',
    destination: {
      store: 'private',
      url,
      etag: 'etag-artifact',
      contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
    },
    createdAt: times.frozen,
    updatedAt: times.verified,
    writtenAt: times.written,
    verifiedAt: times.verified,
  });
  if (
    parsed.status !== 'verified'
    || parsed.object.kind !== 'artifact'
    || parsed.object.sha256 === null
    || parsed.object.byteLength === null
  ) {
    throw new Error('Expected a verified artifact fixture');
  }
  return parsed as PublicationFinalizationRead['artifact'];
}

const content = contentFixture();
const submissionEnvelope = Object.freeze({ schemaVersion: 1, data: content });
const submissionIdentity = canonicalIdentity(submissionEnvelope);
const approvalCatalog = Object.freeze({
  schemaVersion: 2,
  data: { cardManifests: [], packages: [] },
});
const approvalCatalogHash = canonicalIdentity(approvalCatalog).hash;
const plan: FrozenPublicationPlanV2 = {
  configuration: 'configured',
  plannedReleaseId: ids.release,
  sourceLineage: {
    releasePublicationId: ids.releasePublication,
    approvalDecisionId: ids.approval,
    submissionId: ids.submission,
    packageRecordId: ids.packageRecord,
    workItemId: ids.workItem,
    snapshotId: ids.snapshot,
    snapshotHash: '6'.repeat(64),
    validationRunId: ids.validationRun,
    rulesetVersion: 'workshop-validation-v1',
    rulesetManifestHash: '7'.repeat(64),
    reportHash: '8'.repeat(64),
    contentHash: submissionIdentity.hash,
    packageId,
    version,
    baseReleaseId: null,
  },
  environment: 'preview',
  trustDomain: 'preview',
  keyId: 'workshop-preview-v1',
  buildProfile: {
    contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
    archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  },
  publicStoreIdentity: 'workshop-preview-blob-public',
  publicOrigin,
  approvalCatalog,
  approvalCatalogHash,
  frozenAt: times.frozen,
};
const planEnvelope = publicationBuildPlanCodec.encode(plan);
const fixtureBuildPlanHash = canonicalIdentity(planEnvelope).hash;
const fixtureBuildProfileHash = canonicalIdentity(plan.buildProfile).hash;

function buildFixture() {
  const assetUrl = (sha256: string) => publicationObjectUrl(
    publicOrigin,
    releaseAssetPathname(ids.packageRecord, version, sha256),
  );
  const manifest = {
    schemaVersion: 1 as const,
    payload: {
      package: content.package,
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      entries: {
        [worldbookEntryId]: {
          type: 'worldbook' as const,
          path: `worldbooks/${worldbookEntryId}.json`,
          defaultEnabled: true,
        },
        [characterEntryId]: {
          type: 'character' as const,
          path: `characters/${characterEntryId}.json`,
          defaultEnabled: false,
        },
        [regexEntryId]: {
          type: 'regex' as const,
          path: `regex/${regexEntryId}.json`,
          defaultEnabled: false,
        },
      },
      ordering: content.ordering,
      files: [
        {
          path: `worldbooks/${worldbookEntryId}.json`,
          sha256: '9'.repeat(64),
          byteLength: 512,
        },
        {
          path: `characters/${characterEntryId}.json`,
          sha256: 'a'.repeat(64),
          byteLength: 768,
        },
        {
          path: `regex/${regexEntryId}.json`,
          sha256: 'b'.repeat(64),
          byteLength: 256,
        },
        { path: 'README.md', sha256: 'c'.repeat(64), byteLength: 48 },
        { path: 'assets/theme.css', sha256: 'd'.repeat(64), byteLength: 24 },
      ],
      assets: {
        [snowAssetId]: {
          label: content.assets[snowAssetId]!.label,
          path: content.assets[snowAssetId]!.path,
          blobId: `sha256:${snowHash}`,
        },
        [nightAssetId]: {
          label: content.assets[nightAssetId]!.label,
          path: content.assets[nightAssetId]!.path,
          blobId: `sha256:${nightHash}`,
        },
      },
      blobs: [
        {
          blobId: `sha256:${snowHash}`,
          url: assetUrl(snowHash),
          sha256: snowHash,
          mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
          width: 64,
          height: 96,
          byteLength: 128,
        },
        {
          blobId: `sha256:${nightHash}`,
          url: assetUrl(nightHash),
          sha256: nightHash,
          mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
          width: 64,
          height: 96,
          byteLength: 128,
        },
      ],
    },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: 'workshop-preview-v1',
      value: 'A'.repeat(86),
    },
  };
  const manifestIdentity = canonicalIdentity(manifest);
  const buildData = publicationBuildCodec.currentSchema.shape.data.parse({
    buildId: ids.build,
    releasePublicationId: ids.releasePublication,
    attemptId: ids.attempt,
    generation: 1,
    buildPlan: planEnvelope,
    buildPlanHash: fixtureBuildPlanHash,
    buildProfileHash: fixtureBuildProfileHash,
    objectInventoryHash: inventoryHash,
    artifactObjectId: ids.artifactObject,
    assetObjectIds: [ids.assetObjectA, ids.assetObjectB],
    signedManifest: {
      manifest,
      sha256: manifestIdentity.hash,
      byteLength: manifestIdentity.bytes,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-v1',
        trustDomain: 'preview',
      },
    },
    artifact: { sha256: artifactHash, byteLength: 8_192 },
    verification: 'hostile_reader_verified',
    builtAt: times.built,
  });
  const envelope = publicationBuildCodec.encode(buildData);
  return Object.freeze({
    data: buildData,
    envelope,
    hash: canonicalIdentity(envelope).hash,
  });
}

function fixture(): PublicationFinalizationRead {
  return Object.freeze({
    build: buildFixture(),
    submissionContent: Object.freeze({
      data: content,
      envelope: submissionEnvelope,
      hash: submissionIdentity.hash,
      payloadBytes: submissionIdentity.bytes,
    }),
    artifact: verifiedArtifactLedger(),
    assets: Object.freeze([
      verifiedAssetLedger(ids.assetObjectA, 0, snowAssetId, snowHash),
      verifiedAssetLedger(ids.assetObjectB, 1, nightAssetId, nightHash),
    ]),
    relationPackageRecords: Object.freeze({}),
  });
}

describe('ReleaseDocument publication projector', () => {
  it('projects the complete strict public wire deterministically', () => {
    const input = fixture();
    const projected = projectReleaseDocumentWireV2(
      input,
      workshopRegistryPublicationBusinessPort,
    );
    const reversedInput = { ...input, assets: [...input.assets].reverse() };
    const snowUrl = publicationObjectUrl(
      publicOrigin,
      releaseAssetPathname(ids.packageRecord, version, snowHash),
    );
    const nightUrl = publicationObjectUrl(
      publicOrigin,
      releaseAssetPathname(ids.packageRecord, version, nightHash),
    );

    expect(projected).toEqual({
      schemaVersion: 2,
      package: content.package,
      summary: content.summary,
      artifact: {
        sha256: artifactHash,
        byteLength: 8_192,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      entries: {
        [worldbookEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: {
            displayName: 'Snow Worldbook',
            worldbook: worldbook(1, true),
            images: [{
              url: snowUrl,
              theme: 'default',
              tags: ['snow', 'worldbook'],
              comment: 'Worldbook cover',
            }],
          },
        },
        [characterEntryId]: {
          type: 'character',
          defaultEnabled: false,
          content: {
            displayName: 'Snow Character',
            worldbook: worldbook(2, false),
            images: [{
              url: nightUrl,
              theme: 'night',
              tags: ['snow', 'character'],
              comment: 'Night portrait',
            }],
          },
        },
        [regexEntryId]: {
          type: 'regex',
          defaultEnabled: false,
          content: content.entries[regexEntryId]!.content,
        },
      },
      ordering: content.ordering,
      readme: content.readme,
      styles: content.styles,
      assets: {
        [snowAssetId]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          pathname: releaseAssetPathname(ids.packageRecord, version, snowHash),
          normalizerVersion: 'sharp-static-lossless-webp-v2',
          blobId: `sha256:${snowHash}`,
          sha256: snowHash,
          byteLength: 128,
          mediaType: 'image/webp',
          width: 64,
          height: 96,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
        [nightAssetId]: {
          label: 'Night snow',
          path: 'assets/night.webp',
          pathname: releaseAssetPathname(ids.packageRecord, version, nightHash),
          normalizerVersion: 'sharp-static-lossless-webp-v2',
          blobId: `sha256:${nightHash}`,
          sha256: nightHash,
          byteLength: 128,
          mediaType: 'image/webp',
          width: 64,
          height: 96,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
      },
    });
    expect(releaseDocumentWireSchemaV2.parse(projected)).toEqual(projected);
    expect(encodeRegistryCanonicalJson(
      releaseDocumentWireSchemaV2,
      projectReleaseDocumentWireV2(
        reversedInput,
        workshopRegistryPublicationBusinessPort,
      ),
    ).canonicalJson).toBe(encodeRegistryCanonicalJson(
      releaseDocumentWireSchemaV2,
      projected,
    ).canonicalJson);
  });

  it.each([
    ['summary', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          summary: 'Hostile mutable summary',
        },
      },
    })],
    ['README', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          readme: '# Hostile mutable README',
        },
      },
    })],
    ['CSS body', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          styles: { 'assets/theme.css': '.hostile { display: block; }\n' },
        },
      },
    })],
    ['entry body', (input: PublicationFinalizationRead) => {
      const entry = input.submissionContent.data.entries[worldbookEntryId];
      if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
      return {
        ...input,
        submissionContent: {
          ...input.submissionContent,
          data: {
            ...input.submissionContent.data,
            entries: {
              ...input.submissionContent.data.entries,
              [worldbookEntryId]: {
                ...entry,
                content: {
                  ...entry.content,
                  worldbook: { ...entry.content.worldbook, content: 'Hostile mutable body' },
                },
              },
            },
          },
        },
      };
    }],
  ])('rejects a mutable %s that differs from the frozen envelope', (_label, mutate) => {
    expect(() => projectReleaseDocumentWireV2(
      mutate(fixture()),
      workshopRegistryPublicationBusinessPort,
    ))
      .toThrow(RegistryReleaseDocumentProjectionError);
  });

  it.each([
    ['publication lineage', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          package: { ...input.submissionContent.data.package, version: '2.0.0' },
        },
      },
    })],
    ['entry inventory count', (input: PublicationFinalizationRead) => {
      const entries = { ...input.submissionContent.data.entries };
      delete entries[regexEntryId];
      return {
        ...input,
        submissionContent: {
          ...input.submissionContent,
          data: { ...input.submissionContent.data, entries },
        },
      };
    }],
    ['object inventory count', (input: PublicationFinalizationRead) => ({
      ...input,
      assets: input.assets.slice(0, 1),
    })],
    ['public asset pathname', (input: PublicationFinalizationRead) => ({
      ...input,
      assets: [{
        ...input.assets[0]!,
        pathname: releaseAssetPathname(ids.packageRecord, version, 'e'.repeat(64)),
      }, ...input.assets.slice(1)],
    })],
    ['asset LQIP absence', (input: PublicationFinalizationRead) => {
      const first = input.assets[0]!;
      const { blurDataURL, ...object } = first.object;
      void blurDataURL;
      return {
        ...input,
        assets: [{ ...first, object }, ...input.assets.slice(1)],
      } as unknown as PublicationFinalizationRead;
    }],
    ['asset LQIP media type', (input: PublicationFinalizationRead) => {
      const first = input.assets[0]!;
      return {
        ...input,
        assets: [{
          ...first,
          object: {
            ...first.object,
            blurDataURL: 'data:image/png;base64,AAAA',
          },
        }, ...input.assets.slice(1)],
      } as PublicationFinalizationRead;
    }],
    ['artifact content identity', (input: PublicationFinalizationRead) => ({
      ...input,
      artifact: {
        ...input.artifact,
        object: { ...input.artifact.object, sha256: 'f'.repeat(64) },
      },
    })],
    ['verified submission identity', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        payloadBytes: input.submissionContent.payloadBytes + 1,
      },
    })],
  ])('fails closed on a %s mismatch', (_label, mutate) => {
    expect(() => projectReleaseDocumentWireV2(
      mutate(fixture()),
      workshopRegistryPublicationBusinessPort,
    ))
      .toThrow(RegistryReleaseDocumentProjectionError);
  });
});
