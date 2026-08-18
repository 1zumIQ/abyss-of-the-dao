import { createHash } from 'node:crypto';

import type { PublishedCardManifestSnapshot } from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  compileDymodContent,
} from '@/modules/dymod/server';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  packageReleaseAuthoringSnapshotCodec,
  publicationBuildCodec,
  publicationBuildPlanCodec,
  publicationObjectUrl,
  releaseArtifactPathname,
} from '@/modules/publication/domain';
import {
  publicationCanonicalIdentity,
  workshopRegistryPublicationReadPort,
} from '@/modules/publication/server';
import {
  decodePackageListCursor,
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
} from '@/modules/registry/domain';
import { submissionContentCodec } from '@/modules/validation/domain';

import type {
  WorkshopRegistryArtifactRead,
  WorkshopRegistryExactReleaseRead,
  WorkshopRegistryPackageReleaseSummaryRead,
  WorkshopRegistryPersistence,
  WorkshopRegistryPublisherRead,
  WorkshopRegistryReleaseSummaryRead,
  WorkshopRegistryTargetDependencyNodeRead,
  WorkshopRegistryTargetPackageRead,
  WorkshopRegistryTargetSearchReadInput,
  WorkshopRegistryVisiblePackageRead,
} from './persistence';
import {
  MAX_REGISTRY_RELEASE_HISTORY_ITEMS,
  MAX_REGISTRY_TARGET_DEPENDENCY_NODES,
  createWorkshopRegistryService,
} from './service';

type Transaction = Readonly<{ kind: 'registry-test-transaction' }>;

const transaction: Transaction = { kind: 'registry-test-transaction' };
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39001';
const releaseIdV2 = '019b1022-8a8e-7a86-96e8-3d458ac39002';
const releaseIdV10 = '019b1022-8a8e-7a86-96e8-3d458ac39003';
const sourceSubmissionId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac39005';
const approvalDecisionId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac39007';
const snapshotId = '019b1022-8a8e-7a86-96e8-3d458ac39008';
const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac39009';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac3900a';
const buildId = '019b1022-8a8e-7a86-96e8-3d458ac3900b';
const artifactObjectId = '019b1022-8a8e-7a86-96e8-3d458ac3900c';
const origin = 'https://workshop-assets.example';
const signingKeyId = 'workshop-preview-2026-01';
const publishedAt = '2026-07-19T00:12:00.000Z';
const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac3900d';

const publisher: WorkshopRegistryPublisherRead = {
  publisherId,
  currentDisplayName: 'Snow Author',
};

const visiblePackage: WorkshopRegistryVisiblePackageRead = {
  packageRecordId,
  packageId,
  type: 'mod',
  publisher,
};

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function worldbookEntry() {
  return {
    id: 0,
    keys: [],
    secondary_keys: [],
    comment: 'Snow',
    content: 'A quiet field of snow.',
    constant: false,
    selective: false,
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

function releaseContent(version: string) {
  return submissionContentCodec.encode({
    package: {
      type: 'mod',
      id: packageId,
      name: `${publisherId}.snow`,
      version,
      displayName: `Snow ${version}`,
      publisherId,
    },
    summary: `Release ${version}`,
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        content: {
          displayName: `Snow ${version}`,
          worldbook: worldbookEntry(),
          images: [],
        },
      },
    },
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [] },
    readme: '# Snow\n',
    styles: {},
    assets: {},
  });
}

function releaseSnapshot(
  version: string,
  releaseId: string,
  releasedAt = publishedAt,
): WorkshopRegistryReleaseSummaryRead {
  return {
    releaseId,
    packageRecordId,
    packageId,
    version,
    displayName: `Snow ${version}`,
    summary: `Release ${version}`,
    publishedAt: releasedAt,
  };
}

function exactReleaseFixture(
  version = '10.0.0',
  releaseId = releaseIdV10,
): Readonly<{
  exact: WorkshopRegistryExactReleaseRead;
  artifact: WorkshopRegistryArtifactRead;
}> {
  const summary = releaseSnapshot(version, releaseId);
  const content = releaseContent(version);
  const compiled = compileDymodContent({
    submissionContent: content.data,
    verifiedPublicBlobs: [],
  }, { profile: PUBLICATION_BUILD_PROFILE_V1.contentCompiler });
  const files = compiled.files.map((file) => ({
    path: file.path,
    sha256: sha256(file.bytes),
    byteLength: file.bytes.byteLength,
  }));
  const sourceLineage = {
    releasePublicationId,
    approvalDecisionId,
    submissionId: sourceSubmissionId,
    packageRecordId,
    workItemId,
    snapshotId,
    snapshotHash: '2'.repeat(64),
    validationRunId,
    rulesetVersion: 'workshop-ruleset-v1',
    rulesetManifestHash: '3'.repeat(64),
    reportHash: '4'.repeat(64),
    contentHash: '5'.repeat(64),
    packageId,
    version,
    baseReleaseId: null,
  } as const;
  const artifactSha256 = 'b'.repeat(64);
  const artifactByteLength = 4_096;
  const artifactPathname = releaseArtifactPathname(packageRecordId, version);
  const artifactUrl = publicationObjectUrl(origin, artifactPathname);
  const snapshotEnvelope = packageReleaseAuthoringSnapshotCodec.encode({
    releaseId,
    packageRecordId,
    packageId,
    version,
    sourceSubmissionId,
    sourceContentHash: '5'.repeat(64),
    environment: 'preview',
    content,
  });
  const snapshotEnvelopeHash = sha256(requireCanonicalJson(snapshotEnvelope));
  const approvalCatalog = {
    schemaVersion: 1 as const,
    data: { cardManifests: [], packages: [] },
  };
  const buildPlan = publicationBuildPlanCodec.encode({
    configuration: 'configured',
    plannedReleaseId: releaseId,
    sourceLineage,
    environment: 'preview',
    trustDomain: 'preview',
    keyId: signingKeyId,
    buildProfile: PUBLICATION_BUILD_PROFILE_V1,
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: origin,
    approvalCatalog,
    approvalCatalogHash: publicationCanonicalIdentity(approvalCatalog).sha256,
    frozenAt: '2026-07-19T00:00:00.000Z',
  });
  const manifest = {
    schemaVersion: 1 as const,
    payload: { ...compiled.manifestPayloadSource, files },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: signingKeyId,
      value: 'A'.repeat(86),
    },
  };
  const manifestIdentity = publicationCanonicalIdentity(manifest);
  const buildEnvelope = publicationBuildCodec.encode({
    buildId,
    releasePublicationId,
    attemptId,
    generation: 1,
    buildPlan,
    buildPlanHash: publicationCanonicalIdentity(buildPlan).sha256,
    buildProfileHash: publicationCanonicalIdentity(buildPlan.data.buildProfile).sha256,
    objectInventoryHash: '9'.repeat(64),
    artifactObjectId,
    assetObjectIds: [],
    signedManifest: {
      manifest,
      sha256: manifestIdentity.sha256,
      byteLength: manifestIdentity.payloadBytes,
      signature: {
        algorithm: 'Ed25519',
        keyId: signingKeyId,
        trustDomain: 'preview',
      },
    },
    artifact: { sha256: artifactSha256, byteLength: artifactByteLength },
    verification: 'hostile_reader_verified',
    builtAt: '2026-07-19T00:11:00.000Z',
  });
  const buildHash = sha256(requireCanonicalJson(buildEnvelope));
  const release = {
    ...summary,
    snapshotEnvelope,
    snapshotEnvelopeHash,
    snapshotSourceSubmissionId: sourceSubmissionId,
    snapshotSourceContentHash: '5'.repeat(64),
    releaseSubmissionId: sourceSubmissionId,
    releasePublicationId,
    releaseContentHash: '5'.repeat(64),
    releaseAuthoringSnapshotHash: snapshotEnvelopeHash,
    environment: 'preview' as const,
    buildEnvelope,
    buildHash,
    signingKeyId,
    artifactStore: 'private' as const,
    artifactStoreIdentity: 'workshop-preview-blob-private',
    artifactPathname,
    artifactUrl,
    artifactDownloadUrl: null,
    artifactSha256,
    artifactByteLength,
    artifactContentType: 'application/octet-stream',
  };
  const exact: WorkshopRegistryExactReleaseRead = {
    release,
    relations: [{
      relationKind: 'dependency',
      targetId: 'daoyuan.core',
      versionRange: '^5.2.0',
    }],
    entries: [{
      entryId: entryId.slice('entry_'.length),
      kind: 'worldbook',
      ordinal: 0,
      defaultEnabled: true,
    }],
    assets: [],
  };
  return {
    exact,
    artifact: {
      packageRecordId,
      packageId,
      version,
      buildEnvelope,
      buildHash,
      signingKeyId,
      store: 'private',
      storeIdentity: 'workshop-preview-blob-private',
      pathname: artifactPathname,
      url: artifactUrl,
      downloadUrl: null,
      sha256: artifactSha256,
      byteLength: artifactByteLength,
      contentType: 'application/octet-stream',
    },
  };
}

type MutableState = {
  visiblePackage: WorkshopRegistryVisiblePackageRead | null;
  releases: WorkshopRegistryReleaseSummaryRead[];
  exact: WorkshopRegistryExactReleaseRead | null;
  publisher: WorkshopRegistryPublisherRead | null;
  listRows: WorkshopRegistryPackageReleaseSummaryRead[];
  targetPackages: WorkshopRegistryTargetPackageRead[];
  targetDependencyNodes: WorkshopRegistryTargetDependencyNodeRead[];
  targetSearchInputs: WorkshopRegistryTargetSearchReadInput[];
  targetDependencyReadInputs: string[][];
  artifact: WorkshopRegistryArtifactRead | null;
};

function createHarness(
  overrides: Partial<MutableState> = {},
  cardCatalogOverride?: readonly PublishedCardManifestSnapshot[],
) {
  const fixture = exactReleaseFixture();
  const state: MutableState = {
    visiblePackage,
    releases: [releaseSnapshot('10.0.0', releaseIdV10)],
    exact: fixture.exact,
    publisher,
    listRows: [],
    targetPackages: [],
    targetDependencyNodes: [],
    targetSearchInputs: [],
    targetDependencyReadInputs: [],
    artifact: fixture.artifact,
    ...overrides,
  };
  const persistence: WorkshopRegistryPersistence<Transaction> = {
    async listLatestReleases() {
      return state.listRows;
    },
    async readVisiblePackage() {
      return state.visiblePackage;
    },
    async readReleaseSummaries() {
      return state.releases;
    },
    async readExactRelease(_transaction, _packageRecordId, version) {
      return state.exact?.release.version === version ? state.exact : null;
    },
    async readPublicPublisher() {
      return state.publisher;
    },
    async readAvailableTargetPackageIds(_transaction, packageIds) {
      return state.targetPackages
        .map(({ packageId }) => packageId)
        .filter((packageId) => packageIds.includes(packageId));
    },
    async searchTargetPackages(_transaction, input) {
      state.targetSearchInputs.push(input);
      return state.targetPackages.filter(({ packageId: targetId }) => (
        input.afterTargetId === null || targetId > input.afterTargetId
      )).slice(0, input.limit);
    },
    async readLatestTargetDependencyNodes(_transaction, packageIds) {
      state.targetDependencyReadInputs.push([...packageIds]);
      return state.targetDependencyNodes.filter(({ packageId: targetId }) => (
        packageIds.includes(targetId)
      ));
    },
    async readArtifact(_transaction, _packageRecordId, version) {
      return state.artifact?.version === version ? state.artifact : null;
    },
  };
  const cardCatalog = cardCatalogOverride ?? [{
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    manifest: {
      coreVersion: '5.2.0',
      components: [{
        id: 'daoyuan.core',
        displayName: '道渊核心',
        dependencies: {},
        conflicts: {},
      }],
    },
  }] as unknown as readonly PublishedCardManifestSnapshot[];
  let runReadCount = 0;
  return {
    state,
    getRunReadCount: () => runReadCount,
    service: createWorkshopRegistryService({
      persistence,
      runRead: (operation) => {
        runReadCount += 1;
        return operation(transaction);
      },
      loadCardCatalog: async () => cardCatalog,
      expectedEnvironment: 'preview',
      publicOrigin: origin,
      publication: workshopRegistryPublicationReadPort,
    }),
  };
}

describe('Workshop Registry service', () => {
  it('treats soft-deleted packages and non-public publishers as not found', async () => {
    const { service } = createHarness({ visiblePackage: null, publisher: null });
    await expect(service.getLatestPackage({ packageId })).rejects.toMatchObject({
      code: 'PACKAGE_NOT_FOUND',
    });
    await expect(service.getPublisher({ publisherId })).rejects.toMatchObject({
      code: 'PUBLISHER_NOT_FOUND',
    });
  });

  it('fails closed for corrupt bounded release summary projections', async () => {
    const corrupt = {
      ...releaseSnapshot('10.0.0', releaseIdV10),
      displayName: '',
      type: 'mod' as const,
      publisher,
    };
    const { service } = createHarness({ listRows: [corrupt] });
    await expect(service.listPackages(packageListQueryCodec.encode({
      query: null,
      type: 'all',
      cursor: null,
      limit: 30,
    }))).rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('uses SemVer for history and latest detail', async () => {
    const release2 = releaseSnapshot('2.0.0', releaseIdV2, '2026-07-20T00:00:00Z');
    const release10 = releaseSnapshot('10.0.0', releaseIdV10, '2026-07-19T00:00:00Z');
    const fixture10 = exactReleaseFixture('10.0.0', releaseIdV10);
    const { service } = createHarness({
      releases: [release2, release10],
      exact: fixture10.exact,
    });

    await expect(service.getReleaseHistory({ packageId })).resolves.toMatchObject({
      releases: [{ version: '10.0.0' }, { version: '2.0.0' }],
    });
    await expect(service.getLatestPackage({ packageId })).resolves.toMatchObject({
      latestRelease: { version: '10.0.0' },
    });
  });

  it('uses SemVer for bounded package target versions', async () => {
    const release2 = releaseSnapshot('2.0.0', releaseIdV2, '2026-07-20T00:00:00Z');
    const release10 = releaseSnapshot('10.0.0', releaseIdV10, '2026-07-19T00:00:00Z');
    const { service } = createHarness({
      targetPackages: [{
        packageRecordId,
        packageId,
        type: 'mod',
        publisher,
        releases: [release2, release10],
      }],
      targetDependencyNodes: [{
        packageId,
        type: 'mod',
        version: '10.0.0',
        dependencies: { 'daoyuan.core': '^5.2.0' },
      }],
    });
    await expect(service.listTargets(registryTargetsQueryCodec.encode({
      query: 'Snow 10',
      cursor: null,
      limit: 20,
    })))
      .resolves.toMatchObject({
        targets: [{
          kind: 'package',
          targetId: packageId,
          availableVersions: ['10.0.0', '2.0.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [{
            declaredById: packageId,
            targetId: 'daoyuan.core',
            range: '^5.2.0',
          }],
        }],
        nextCursor: null,
      });
  });

  it('projects an indirect core path from the trusted published dependency graph', async () => {
    const bridgeId = 'dlc:daoyuan.bridge';
    const latest = releaseSnapshot('10.0.0', releaseIdV10);
    const harness = createHarness({
      targetPackages: [{
        packageRecordId,
        packageId,
        type: 'mod',
        publisher,
        releases: [latest],
      }],
      targetDependencyNodes: [{
        packageId,
        type: 'mod',
        version: '10.0.0',
        dependencies: { [bridgeId]: '^2.0.0' },
      }, {
        packageId: bridgeId,
        type: 'dlc',
        version: '2.1.0',
        dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
      }],
    });

    await expect(harness.service.listTargets(registryTargetsQueryCodec.encode({
      query: 'snow',
      cursor: null,
      limit: 20,
    }))).resolves.toMatchObject({
      targets: [{
        targetId: packageId,
        knownCoreDependencyPath: [{
          declaredById: packageId,
          targetId: bridgeId,
          range: '^2.0.0',
        }, {
          declaredById: bridgeId,
          targetId: 'daoyuan.core',
          range: '>=5.1.0 <6.0.0',
        }],
      }],
    });
    expect(harness.state.targetDependencyReadInputs).toEqual([
      [packageId],
      [bridgeId],
    ]);
  });

  it('fails closed when a published target has no trusted path to core', async () => {
    const missingDependencyId = 'dlc:daoyuan.missing';
    const harness = createHarness({
      targetPackages: [{
        packageRecordId,
        packageId,
        type: 'mod',
        publisher,
        releases: [releaseSnapshot('10.0.0', releaseIdV10)],
      }],
      targetDependencyNodes: [{
        packageId,
        type: 'mod',
        version: '10.0.0',
        dependencies: { [missingDependencyId]: '^1.0.0' },
      }],
    });

    await expect(harness.service.listTargets(registryTargetsQueryCodec.encode({
      query: 'snow',
      cursor: null,
      limit: 20,
    }))).rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
    expect(harness.state.targetDependencyReadInputs).toEqual([
      [packageId],
      [missingDependencyId],
    ]);
  });

  it('fails closed before an oversized target dependency closure is queried', async () => {
    const dependencies = Object.fromEntries(Array.from(
      { length: MAX_REGISTRY_TARGET_DEPENDENCY_NODES },
      (_, index) => [
        `dlc:daoyuan.dep_${index.toString().padStart(4, '0')}`,
        '^1.0.0',
      ],
    ));
    const harness = createHarness({
      targetPackages: [{
        packageRecordId,
        packageId,
        type: 'mod',
        publisher,
        releases: [releaseSnapshot('10.0.0', releaseIdV10)],
      }],
      targetDependencyNodes: [{
        packageId,
        type: 'mod',
        version: '10.0.0',
        dependencies,
      }],
    });

    await expect(harness.service.listTargets(registryTargetsQueryCodec.encode({
      query: 'snow',
      cursor: null,
      limit: 20,
    }))).rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
    expect(harness.state.targetDependencyReadInputs).toEqual([[packageId]]);
  });

  it('binds publisher pagination cursors to the publisher scope', async () => {
    const first = releaseSnapshot('10.0.0', releaseIdV10, '2026-07-20T00:00:00Z');
    const second = releaseSnapshot('2.0.0', releaseIdV2, '2026-07-19T00:00:00Z');
    const { service } = createHarness({
      listRows: [first, second].map((release) => ({
        ...release,
        type: 'mod' as const,
        publisher,
      })),
    });
    const result = await service.listPublisherPackages(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor: null, limit: 1 }),
    );
    expect(result.nextCursor).not.toBeNull();
    await expect(decodePackageListCursor(result.nextCursor ?? '', {
      query: null,
      type: 'mod',
      publisherId,
    })).resolves.toMatchObject({ packageId });
    await expect(decodePackageListCursor(result.nextCursor ?? '', {
      query: null,
      type: 'mod',
      publisherId: `pub_v1_${'b'.repeat(32)}`,
    })).rejects.toMatchObject({ code: 'CURSOR_QUERY_MISMATCH' });
  });

  it('rejects exact releases whose frozen snapshot and build identities diverge', async () => {
    const fixture = exactReleaseFixture();
    const snapshotEnvelope = structuredClone(fixture.exact.release.snapshotEnvelope) as {
      data: { content: { data: { summary: string } } };
    };
    snapshotEnvelope.data.content.data.summary = 'Tampered after publication';
    const mismatched = {
      ...fixture.exact,
      release: {
        ...fixture.exact.release,
        snapshotEnvelope,
      },
    };
    const { service } = createHarness({ exact: mismatched });
    await expect(service.getExactRelease({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('requires snapshot row hashes and release source lineage to close exactly', async () => {
    const fixture = exactReleaseFixture();
    const hashMismatch = {
      ...fixture.exact,
      release: {
        ...fixture.exact.release,
        releaseAuthoringSnapshotHash: '0'.repeat(64),
      },
    };
    const first = createHarness({ exact: hashMismatch });
    await expect(first.service.getExactRelease({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });

    const lineageMismatch = {
      ...fixture.exact,
      release: {
        ...fixture.exact.release,
        releaseSubmissionId: '019b1022-8a8e-7a86-96e8-3d458ac39999',
      },
    };
    const second = createHarness({ exact: lineageMismatch });
    await expect(second.service.getExactRelease({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('rejects a jointly rehashed row and snapshot that drift from the build plan', async () => {
    const fixture = exactReleaseFixture();
    const replacementSubmissionId = '019b1022-8a8e-7a86-96e8-3d458ac39999';
    const snapshotEnvelope = structuredClone(fixture.exact.release.snapshotEnvelope) as {
      data: { sourceSubmissionId: string };
    };
    snapshotEnvelope.data.sourceSubmissionId = replacementSubmissionId;
    const replacementHash = sha256(requireCanonicalJson(snapshotEnvelope));
    const drifted = {
      ...fixture.exact,
      release: {
        ...fixture.exact.release,
        snapshotEnvelope,
        snapshotEnvelopeHash: replacementHash,
        releaseAuthoringSnapshotHash: replacementHash,
        snapshotSourceSubmissionId: replacementSubmissionId,
        releaseSubmissionId: replacementSubmissionId,
      },
    };
    const { service } = createHarness({ exact: drifted });
    await expect(service.getExactRelease({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('requires the complete compiled file set to match the signed manifest', async () => {
    const fixture = exactReleaseFixture();
    const buildEnvelope = structuredClone(fixture.exact.release.buildEnvelope) as {
      data: { signedManifest: { manifest: { payload: {
        files: Array<{ path: string; sha256: string; byteLength: number }>;
      } } } };
    };
    const nonReadme = buildEnvelope.data.signedManifest.manifest.payload.files.find(
      ({ path }) => path !== 'README.md',
    );
    if (!nonReadme) throw new Error('Expected a compiled entry file');
    nonReadme.sha256 = '0'.repeat(64);
    const tampered = {
      ...fixture.exact,
      release: { ...fixture.exact.release, buildEnvelope },
    };
    const { service } = createHarness({ exact: tampered });
    await expect(service.getExactRelease({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('aggregates each public page from one read transaction snapshot', async () => {
    const target = {
      ...releaseSnapshot('10.0.0', releaseIdV10),
      type: 'mod' as const,
      publisher,
    };
    const { service, getRunReadCount } = createHarness({ listRows: [target] });

    await service.getLatestPackagePage({ packageId });
    expect(getRunReadCount()).toBe(1);
    const exactPage = await service.getExactReleasePage({
      packageId,
      version: '10.0.0',
    });
    expect(exactPage).toMatchObject({
      package: { packageId, latestRelease: { version: '10.0.0' } },
      release: { packageId, version: '10.0.0' },
      history: { packageId },
    });
    expect(exactPage).not.toHaveProperty('detail');
    expect(getRunReadCount()).toBe(2);
    await service.getPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor: null, limit: 30 }),
    );
    expect(getRunReadCount()).toBe(3);
  });

  it('fails closed before projecting oversized release history', async () => {
    const summary = releaseSnapshot('10.0.0', releaseIdV10);
    const historyHarness = createHarness({
      releases: Array.from(
        { length: MAX_REGISTRY_RELEASE_HISTORY_ITEMS + 1 },
        () => summary,
      ),
    });
    await expect(historyHarness.service.getReleaseHistory({ packageId }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });

  it('bounds target versions with explicit truncation and server search limits', async () => {
    const releases = Array.from({ length: 33 }, (_, index) => releaseSnapshot(
      `1.${32 - index}.0`,
      `019b1022-8a8e-7a86-96e8-${(20_000 + index).toString(16).padStart(12, '0')}`,
    ));
    const targetHarness = createHarness({
      targetPackages: [{
        packageRecordId,
        packageId,
        type: 'mod',
        publisher,
        releases,
      }],
      targetDependencyNodes: [{
        packageId,
        type: 'mod',
        version: '1.32.0',
        dependencies: { 'daoyuan.core': '^5.2.0' },
      }],
    });
    const result = await targetHarness.service.listTargets(
      registryTargetsQueryCodec.encode({ query: 'snow', cursor: null, limit: 20 }),
    );

    expect(result.targets[0]).toMatchObject({
      targetId: packageId,
      availableVersionsTruncated: true,
    });
    expect(result.targets[0]?.availableVersions).toHaveLength(32);
    expect(targetHarness.state.targetSearchInputs).toEqual([{
      query: 'snow',
      afterTargetId: null,
      limit: 21,
      versionLimit: 33,
    }]);
  });

  it('paginates deterministic component search without reading the release catalog', async () => {
    const catalog = [{
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      manifest: {
        coreVersion: '5.2.0',
        components: [{
          id: 'daoyuan.core',
          displayName: '道渊核心',
          dependencies: {},
          conflicts: {},
        }, {
          id: 'daoyuan.桃花灼灼',
          displayName: '道渊桃花',
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
        }],
      },
    }] as unknown as readonly PublishedCardManifestSnapshot[];
    const harness = createHarness({}, catalog);
    const first = await harness.service.listTargets(registryTargetsQueryCodec.encode({
      query: '道渊',
      cursor: null,
      limit: 1,
    }));

    expect(first.targets.map(({ targetId }) => targetId)).toEqual(['daoyuan.core']);
    expect(first.nextCursor).not.toBeNull();
    const second = await harness.service.listTargets(registryTargetsQueryCodec.encode({
      query: '道渊',
      cursor: first.nextCursor,
      limit: 1,
    }));
    expect(second).toMatchObject({
      targets: [{
        targetId: 'daoyuan.桃花灼灼',
        knownCoreDependencyPath: [{
          declaredById: 'daoyuan.桃花灼灼',
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
      }],
      nextCursor: null,
    });
    expect(harness.state.targetSearchInputs).toEqual([{
      query: '道渊',
      afterTargetId: 'daoyuan.core',
      limit: 1,
      versionLimit: 33,
    }]);
  });

  it('keeps compatibility redirects limited to historical public artifacts', async () => {
    const fixture = exactReleaseFixture();
    const publicUrl = publicationObjectUrl(origin, fixture.artifact.pathname);
    const legacyPublicArtifact = {
      ...fixture.artifact,
      store: 'public' as const,
      storeIdentity: 'workshop-preview-blob-public',
      url: publicUrl,
      downloadUrl: `${publicUrl}?download=1`,
    };
    const { service, state } = createHarness({ artifact: legacyPublicArtifact });
    await expect(service.getArtifactRedirect({ packageId, version: '10.0.0' }))
      .resolves.toMatchObject({
        packageId,
        version: '10.0.0',
        location: legacyPublicArtifact.downloadUrl,
        artifact: { sha256: fixture.artifact.sha256 },
      });

    state.artifact = fixture.artifact;
    await expect(service.getArtifactRedirect({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });

    state.artifact = { ...fixture.artifact, pathname: 'packages/wrong/artifact.dymod' };
    await expect(service.getArtifactRedirect({ packageId, version: '10.0.0' }))
      .rejects.toMatchObject({ code: 'REGISTRY_UNAVAILABLE' });
  });
});
