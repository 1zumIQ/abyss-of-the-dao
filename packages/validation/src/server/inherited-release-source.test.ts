import { describe, expect, it } from 'vitest';

import {
  legacyEntryContentMarker,
  normalizeLegacyEntryContentRecord,
} from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';

import { sha256CanonicalJson } from './canonical';
import {
  projectInheritedReleaseValidationSources,
  type ValidationReleaseAuthoringSnapshotDecoder,
} from './inherited-release-source';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const releaseId = '01890d57-02d8-7cc1-98a1-123456789a0c';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a02';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const contentHash = 'a'.repeat(64);
const source = {
  privateObjectId: '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f',
  blobId: `sha256:${'d'.repeat(64)}`,
  byteLength: 300,
};

// A shipped v1 snapshot froze its Regex body inline.
const regexContent = {
  id: regexId, scriptName: '示例正则', disabled: false, runOnEdit: true, findRegex: '/门派/(.*)/', trimStrings: [],
  replaceString: '$1', placement: [1], substituteRegex: 0, minDepth: null, maxDepth: 0, markdownOnly: false, promptOnly: true,
};
const originalSnapshot = {
  schemaVersion: 1,
  data: {
    releaseId,
    packageRecordId,
    packageId,
    version: '1.0.0',
    sourceSubmissionId: submissionId,
    sourceContentHash: contentHash,
    environment: 'production',
    content: {
      schemaVersion: 1,
      data: {
        package: { type: 'mod', id: packageId, name: `${publisherId}.snow`, version: '1.0.0', displayName: '示例 MOD', publisherId },
        summary: '一个用于夹具的最小 MOD',
        tags: ['story'],
        dependencies: { 'daoyuan.core': '^1.0.0' },
        conflicts: {},
        entries: { [entryId]: { type: 'regex', content: regexContent } },
        ordering: { worldbookOrder: [], regexOrder: [entryId], styleOrder: [] },
        readme: null,
        styles: {},
        assets: {},
      },
    },
  },
};
// The backfill replaced only the moved body; the row keeps the original hash.
const markedSnapshot = structuredClone(originalSnapshot);
(markedSnapshot.data.content.data.entries as Record<string, unknown>)[entryId] = {
  type: 'regex',
  content: legacyEntryContentMarker(source, { name: '示例正则', enabled: true, localId: regexId }),
};
const originalHash = sha256CanonicalJson(originalSnapshot).sha256;

const decoder: ValidationReleaseAuthoringSnapshotDecoder = {
  decode: (persisted) => packageReleaseAuthoringSnapshotCodec.decode(persisted).data,
};

function project(snapshotEnvelope: unknown, snapshotHash: string, draftBlobId = source.blobId) {
  return projectInheritedReleaseValidationSources({
    packageRecordId,
    packageId,
    packageType: 'mod',
    blobEnvironment: 'production',
    draftAssets: {},
    draftEntries: {
      [entryId]: {
        type: 'regex',
        name: '示例正则',
        enabled: true,
        localId: regexId,
        source: { kind: 'inherited_release', releaseId, ...source, blobId: draftBlobId },
      } as { type: string },
    },
    release: {
      releaseId,
      submissionId,
      packageRecordId,
      packageId,
      version: '1.0.0',
      environment: 'production',
      contentHash,
      authoringSnapshotHash: snapshotHash,
    },
    snapshot: {
      releaseId,
      packageRecordId,
      sourceSubmissionId: submissionId,
      sourceContentHash: contentHash,
      snapshotEnvelope,
      snapshotHash,
    },
    releaseAssets: [],
    releaseAuthoringSnapshotDecoder: decoder,
  });
}

describe('projectInheritedReleaseValidationSources', () => {
  it('accepts a backfilled snapshot that keeps its original recorded hash', () => {
    expect(sha256CanonicalJson(markedSnapshot).sha256).not.toBe(originalHash);

    expect(project(markedSnapshot, originalHash)).toEqual({
      baseRelease: { releaseId, version: '1.0.0' },
      assetSources: {},
    });
  });

  it('rejects an inherited reference the marked snapshot does not retain', () => {
    expect(project(markedSnapshot, originalHash, `sha256:${'e'.repeat(64)}`)).toBeNull();
  });

  it('rejects an unmarked snapshot whose hash does not match its record', () => {
    // The current reference form decodes, so only the hash gate can reject it.
    const unmarked = normalizeLegacyEntryContentRecord('release_authoring_snapshot', markedSnapshot);
    expect(project(unmarked, sha256CanonicalJson(unmarked).sha256)).not.toBeNull();

    expect(project(unmarked, originalHash)).toBeNull();
  });
});
