import { describe, expect, it } from 'vitest';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  frozenPublicationPlanDataSchemaV1,
  publicationBuildPlanCodec,
  publicationFailureCodec,
} from '@/modules/publication/domain';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution';

import {
  decodePersistedPublicationBuildPlan,
  decodePersistedPublicationFailure,
  publicationCanonicalIdentity,
} from './canonical';

const ids = Object.freeze({
  releasePublication: '019b1022-8a8e-7a86-96e8-3d458ac39201',
  approval: '019b1022-8a8e-7a86-96e8-3d458ac39202',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac39203',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39204',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac39205',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac39206',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac39207',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39208',
});

const hash = 'a'.repeat(64);

function configuredPlanEnvelope() {
  const catalog = trustedCatalogSnapshotCodec.encode({ cardManifests: [], packages: [] });
  return publicationBuildPlanCodec.encode(frozenPublicationPlanDataSchemaV1.parse({
    configuration: 'configured',
    plannedReleaseId: ids.release,
    sourceLineage: {
      releasePublicationId: ids.releasePublication,
      approvalDecisionId: ids.approval,
      submissionId: ids.submission,
      packageRecordId: ids.packageRecord,
      workItemId: ids.workItem,
      snapshotId: ids.snapshot,
      snapshotHash: hash,
      validationRunId: ids.validationRun,
      rulesetVersion: 'canonical-test-v1',
      reportHash: hash,
      contentHash: hash,
      packageId: `mod:pub_v1_${'b'.repeat(32)}.canonical`,
      version: '1.0.0',
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'workshop-preview-canonical-test',
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: 'https://workshop-canonical.example',
    approvalCatalog: catalog,
    approvalCatalogHash: publicationCanonicalIdentity(catalog).sha256,
    frozenAt: '2026-07-19T00:00:00.000Z',
  }));
}

describe('publication persisted canonical decoders', () => {
  it('verifies failure wire identity before stripping same-version additions', () => {
    const encoded = publicationFailureCodec.encode({
      code: 'PUBLICATION_TEST_FAILURE',
      classification: 'infrastructure',
      retryable: true,
      safeMessage: 'Publication failed safely',
    });
    const persisted = {
      ...encoded,
      data: { ...encoded.data, providerDetail: 'must be stripped' },
      traceId: 'must be stripped',
    };
    expect(decodePersistedPublicationFailure(
      persisted,
      publicationCanonicalIdentity(persisted).sha256,
    )).toEqual(encoded);
    expect(() => decodePersistedPublicationFailure(persisted, '0'.repeat(64)))
      .toThrow(expect.objectContaining({
        code: 'PUBLICATION_FAILURE_HASH_MISMATCH',
      }));
  });

  it('verifies the raw nested catalog before build-plan normalization', () => {
    const encoded = configuredPlanEnvelope();
    const persistedCatalog = {
      ...encoded.data.approvalCatalog,
      data: {
        ...encoded.data.approvalCatalog.data,
        catalogGeneration: 2,
      },
      traceId: 'catalog-wire-field',
    };
    const persisted = {
      ...encoded,
      data: {
        ...encoded.data,
        approvalCatalog: persistedCatalog,
        approvalCatalogHash: publicationCanonicalIdentity(persistedCatalog).sha256,
        planGeneration: 2,
      },
      traceId: 'plan-wire-field',
    };
    const expected = publicationBuildPlanCodec.encode({
      ...encoded.data,
      approvalCatalogHash: persisted.data.approvalCatalogHash,
    });
    expect(decodePersistedPublicationBuildPlan(
      persisted,
      publicationCanonicalIdentity(persisted).sha256,
    )).toEqual(expected);

    const corruptedCatalogIdentity = {
      ...persisted,
      data: { ...persisted.data, approvalCatalogHash: '0'.repeat(64) },
    };
    expect(() => decodePersistedPublicationBuildPlan(
      corruptedCatalogIdentity,
      publicationCanonicalIdentity(corruptedCatalogIdentity).sha256,
    )).toThrow(expect.objectContaining({
      code: 'PUBLICATION_APPROVAL_CATALOG_HASH_MISMATCH',
    }));
  });
});
