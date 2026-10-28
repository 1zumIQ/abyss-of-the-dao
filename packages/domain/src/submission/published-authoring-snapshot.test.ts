import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { packageReleaseAuthoringSnapshotCodec } from './published-authoring-snapshot';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const hash = 'a'.repeat(64);
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const modPackageId = `mod:${publisherId}.snow`;
const releaseId = '01890d57-02d8-7cc1-98a1-123456789a0c';

/**
 * Frozen bytes of the release-revision v1 SubmissionContent writer, embedded
 * verbatim as the released content of the frozen authoring snapshots (see
 * submission-content.test.ts for the standalone content fixture).
 */
const regexEntryJson = `{"id":"${regexId}","scriptName":"示例正则","disabled":false,"runOnEdit":true,"findRegex":"/门派/(.*)/","trimStrings":[],"replaceString":"$1","placement":[1],"substituteRegex":0,"minDepth":null,"maxDepth":0,"markdownOnly":false,"promptOnly":true}`;
const submissionContentV1DataJson = `{"package":{"type":"mod","id":"${modPackageId}","name":"${publisherId}.snow","version":"1.0.0","displayName":"示例 MOD","publisherId":"${publisherId}"},"summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{"daoyuan.core":"^1.0.0"},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":${regexEntryJson}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[]},"readme":null,"styles":{},"assets":{}}`;
const submissionContentV2DataJson = `{"package":{"type":"mod","id":"${modPackageId}","name":"${publisherId}.snow","version":"1.0.0","displayName":"示例 MOD","publisherId":"${publisherId}"},"summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{"daoyuan.core":"^1.0.0"},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":${regexEntryJson}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[],"openingPresetOrder":[]},"openingPresets":{},"readme":null,"styles":{},"assets":{}}`;

/**
 * Frozen bytes of the PackageReleaseAuthoringSnapshot writers. The v1
 * envelope mirrors the release-revision key set (content persisted as v1);
 * the v2 envelope mirrors the current writer after SubmissionContent moved
 * to v2.
 */
const snapshotFieldsJson = `"releaseId":"${releaseId}","packageRecordId":"01890d57-02d8-7cc1-98a1-123456789a02","packageId":"${modPackageId}","version":"1.0.0","sourceSubmissionId":"01890d57-02d8-7cc1-98a1-123456789a01","sourceContentHash":"${hash}","environment":"production"`;
const frozenAuthoringSnapshotV1 = `{"schemaVersion":1,"data":{${snapshotFieldsJson},"content":{"schemaVersion":1,"data":${submissionContentV1DataJson}}}}`;
const frozenAuthoringSnapshotV2 = `{"schemaVersion":2,"data":{${snapshotFieldsJson},"content":{"schemaVersion":2,"data":${submissionContentV2DataJson}}}}`;

describe('package release authoring snapshot persistence codec', () => {
  it('migrates frozen v1 snapshot bytes and normalizes the inner content to v3', () => {
    const decoded = decodeFrozenBytes(packageReleaseAuthoringSnapshotCodec, frozenAuthoringSnapshotV1);

    expect(decoded.schemaVersion).toBe(3);
    // The migration re-reads the persisted v1 content through the
    // SubmissionContent codec, normalizing the additive collections.
    expect(decoded.data.content.schemaVersion).toBe(3);
    expect(decoded.data.content.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.content.data.openingPresets).toEqual({});
    expect(decoded.data.content.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing release identity and content survive unchanged.
    expect(decoded.data.releaseId).toBe(releaseId);
    expect(decoded.data.content.data.package).toMatchObject({
      id: modPackageId,
      version: '1.0.0',
    });
    expect(decoded.data.content.data.ordering.regexOrder).toEqual([entryId]);
  });

  it('migrates frozen v2 snapshot bytes with v3 inner content', () => {
    const decoded = decodeFrozenBytes(packageReleaseAuthoringSnapshotCodec, frozenAuthoringSnapshotV2);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.content.schemaVersion).toBe(3);
    expect(decoded.data.content.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.content.data.openingPresets).toEqual({});
    expect(decoded.data.environment).toBe('production');
  });

  it('fails closed on a future snapshot envelope version', () => {
    expect(packageReleaseAuthoringSnapshotCodec.safeDecode({
      ...decodeFrozenBytes(packageReleaseAuthoringSnapshotCodec, frozenAuthoringSnapshotV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });
});
