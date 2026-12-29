import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { describe, expect, it } from 'vitest';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
  decodeValidationSnapshotWithLineage,
  encodeSubmissionContent,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
} from './canonical';
import { freezeWorkshopValidationCatalog } from './catalog';
import { encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import { encodeSubmissionCandidate } from './submission-projection';
import { runValidationRuleset } from './runner';
import { lowerWorkshopEntryOperations } from '@daoyuan/domain/entry-content';
import { legacyEntryContentMarker } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  validationSnapshotCodec,
  type ValidationAssetSourceV1,
} from '@daoyuan/domain/submission/validation-snapshot';
import type { TrustedCardManifestV1 } from '@daoyuan/domain/resolution/contracts';
import {
  createValidationAssetSourcesForDraft,
  createValidScriptValidationDraft,
  createValidStoredValidationSnapshot,
  createValidValidationDraftWithAssets,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { loadPublishedTrustedCardManifests } from '@daoyuan/validation/resolution/server/published-catalog';
import { CanonicalJsonTexts } from '@daoyuan/schema/canonical-json';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

describe('validation canonical identities and code registry', () => {
  it('hashes current snapshot envelopes with deterministic JCS', () => {
    const snapshot = createValidStoredValidationSnapshot();
    const first = encodeValidationSnapshotFixture(snapshot);
    const reordered = createValidStoredValidationSnapshot({
      draft: {
        ...createValidValidationSnapshot().draft.data,
        conflicts: Object.fromEntries(Object.entries(snapshot.draft.data.conflicts).reverse()),
        dependencies: Object.fromEntries(Object.entries(snapshot.draft.data.dependencies).reverse()),
      },
    });
    const second = encodeValidationSnapshotFixture(reordered);

    expect(second.canonicalJson).toBe(first.canonicalJson);
    expect(second.snapshotHash).toBe(first.snapshotHash);
    expect(decodeValidationSnapshot(first.envelope, {
      snapshotHash: first.snapshotHash,
      payloadBytes: first.payloadBytes,
    })).toEqual(first);
    const extendedEnvelope = {
      ...first.envelope,
      envelopeExtension: true,
      data: { ...first.envelope.data, snapshotExtension: true },
    };
    const extendedIdentity = canonicalJsonIdentity(extendedEnvelope);
    const decodedExtended = decodeValidationSnapshot(extendedEnvelope, {
      snapshotHash: extendedIdentity.sha256,
      payloadBytes: new TextEncoder().encode(extendedIdentity.canonicalJson).byteLength,
    });
    expect(decodedExtended.envelope).toEqual(first.envelope);
    expect(decodedExtended.snapshotHash).toBe(extendedIdentity.sha256);

    const extendedCatalog = {
      ...first.envelope.data.trustedCatalog,
      extension: true,
      data: {
        ...first.envelope.data.trustedCatalog.data,
        extension: true,
      },
    };
    const extendedCatalogSnapshot = {
      ...first.envelope,
      data: {
        ...first.envelope.data,
        trustedCatalog: extendedCatalog,
        catalogHash: first.envelope.data.catalogHash,
      },
    };
    const extendedCatalogIdentity = canonicalJsonIdentity(extendedCatalogSnapshot);
    const normalized = decodeValidationSnapshot(extendedCatalogSnapshot, {
      snapshotHash: extendedCatalogIdentity.sha256,
      payloadBytes: new TextEncoder()
        .encode(extendedCatalogIdentity.canonicalJson).byteLength,
    });
    expect(normalized.envelope.data.trustedCatalog)
      .toEqual(first.envelope.data.trustedCatalog);
    expect(normalized.envelope.data.catalogHash).toBe(first.envelope.data.catalogHash);
  });

  it('binds the verified Draft wire identity and fails closed on snapshot drift', () => {
    const snapshot = createValidStoredValidationSnapshot();
    const differentSourceDraft = encodeValidationSnapshotFixture({
      ...snapshot,
      sourceDraftHash: '0'.repeat(64),
    });
    expect(differentSourceDraft.snapshotHash)
      .not.toBe(encodeValidationSnapshotFixture(snapshot).snapshotHash);
    const encoded = encodeValidationSnapshotFixture(snapshot);
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: '0'.repeat(64),
      payloadBytes: encoded.payloadBytes,
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: encoded.snapshotHash + 'f',
      payloadBytes: encoded.payloadBytes,
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: encoded.snapshotHash,
      payloadBytes: encoded.payloadBytes + 1,
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH' }));

    const poisonedEnvelope = {
      ...encoded.envelope,
      data: {
        ...encoded.envelope.data,
        sourceDraftHash: '0'.repeat(64),
      },
    };
    expect(() => decodeValidationSnapshot(poisonedEnvelope, {
      snapshotHash: encoded.snapshotHash,
      payloadBytes: encoded.payloadBytes,
    }))
      .toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
    const poisonedIdentity = canonicalJsonIdentity(poisonedEnvelope);
    expect(() => decodeValidationSnapshot(
      poisonedEnvelope,
      {
        snapshotHash: poisonedIdentity.sha256,
        payloadBytes: new TextEncoder().encode(poisonedIdentity.canonicalJson).byteLength,
      },
    )).not.toThrow();
    expect(() => decodeValidationSnapshotWithLineage(
      poisonedEnvelope,
      {
        snapshotHash: poisonedIdentity.sha256,
        payloadBytes: new TextEncoder().encode(poisonedIdentity.canonicalJson).byteLength,
        packageRecordId: snapshot.packageRecordId,
        workItemId: snapshot.workItemId,
        draftId: snapshot.draftId,
        revision: snapshot.revision,
        sourceDraftHash: snapshot.sourceDraftHash,
      },
    )).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
  });

  it('stores the bytes a complete parse and serialization would store', async () => {
    const inheritedReleaseId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const draft = createValidValidationDraftWithAssets(['assets/a.webp', 'assets/b.webp'], '');
    const [, inheritedAssetId] = Object.keys(draft.assets);
    const { source: _private, ...inheritedAsset } = draft.assets[inheritedAssetId!]!;
    draft.assets[inheritedAssetId!] = {
      ...inheritedAsset,
      source: { kind: 'inherited_release', releaseId: inheritedReleaseId, assetId: inheritedAssetId!, blobId: inheritedAsset.blobId },
    };
    const script = createValidScriptValidationDraft();
    draft.entries = script.entries;
    draft.ordering = { ...draft.ordering, worldbookOrder: script.ordering.worldbookOrder, scriptOrder: script.ordering.scriptOrder };
    const sources = createValidationAssetSourcesForDraft(draft);
    const { privateObjectId: _object, ...inheritedMetadata } = sources[inheritedAssetId!] as Extract<ValidationAssetSourceV1, { kind: 'draft_private' }>;
    const { trustedCatalog: _catalog, catalogHash: _hash, ...facts } = createValidStoredValidationSnapshot({
      draft,
      baseRelease: { releaseId: inheritedReleaseId, version: '0.9.0' },
      assetSources: {
        ...sources,
        [inheritedAssetId!]: {
          ...inheritedMetadata, kind: 'inherited_release', releaseId: inheritedReleaseId, assetId: inheritedAssetId!,
        },
      },
    });

    // The published CardManifests, with their texts recorded as the catalog provider records them.
    const texts = new CanonicalJsonTexts();
    const cardManifests = deepFreeze(await loadPublishedTrustedCardManifests()) as TrustedCardManifestV1[];
    texts.record(cardManifests);
    const catalog = freezeWorkshopValidationCatalog({ cardManifests, packages: [] }, texts);

    const encoded = encodeValidationSnapshot(facts, catalog);
    const envelope = validationSnapshotCodec.encode({
      ...facts, catalogHash: canonicalJsonSha256(catalog.envelope), trustedCatalog: catalog.envelope,
    });
    const reference = canonicalJsonIdentity(envelope);
    expect(encoded.envelope).toEqual(envelope);
    // `toBe` on the texts would print both catalogs when they differ.
    expect(encoded.canonicalJson === reference.canonicalJson).toBe(true);
    expect(encoded.snapshotHash).toBe(reference.sha256);
    expect(encoded.payloadBytes).toBe(reference.payloadBytes);
  });

  it('refuses a snapshot whose asset evidence does not cover its Draft', () => {
    const draft = createValidValidationDraftWithAssets(['assets/a.webp'], '');
    const snapshot = createValidStoredValidationSnapshot({
      draft, assetSources: createValidationAssetSourcesForDraft(draft),
    });

    expect(() => encodeValidationSnapshotFixture({ ...snapshot, assetSources: {} }))
      .toThrow(zodIssue(['assetSources'], 'custom'));
  });

  it('checks the catalog hash of a snapshot whose recorded bytes it cannot verify', () => {
    const native = createValidValidationSnapshot({ draft: createValidScriptValidationDraft() });
    const { draft } = native;
    // Entry-content 2 named no operations. The moved script body leaves only its marker,
    // so the recorded hash cannot match.
    const entries = {
      ...lowerWorkshopEntryOperations(draft.data.entries, 2),
      [validationTestIds.scriptEntryId]: {
        type: 'script',
        content: legacyEntryContentMarker(
          { privateObjectId: validationTestIds.privateObjectId, blobId: `sha256:${'d'.repeat(64)}`, byteLength: 300 },
          { name: 'Round counter', enabled: true, localId: null },
        ),
      },
    };
    const envelope = {
      schemaVersion: 3,
      data: { ...native, draft: { ...draft, data: { ...draft.data, contentVersion: 2, entries } } },
    };
    const recorded = { snapshotHash: 'e'.repeat(64), payloadBytes: 1 };

    const pinned = decodeValidationSnapshot(envelope, recorded, true);
    expect(pinned.snapshotHash).toBe(recorded.snapshotHash);
    expect(pinned.legacySnapshot).toEqual({ envelope, sha256: recorded.snapshotHash, payloadBytes: recorded.payloadBytes });
    expect(() => decodeValidationSnapshot({
      ...envelope, data: { ...envelope.data, catalogHash: '0'.repeat(64) },
    }, recorded)).toThrow(expect.objectContaining({ code: 'CATALOG_HASH_MISMATCH' }));
  });

  it('emits the current snapshot envelope with its canonical identity', () => {
    const snapshot = createValidStoredValidationSnapshot();
    const encoded = encodeValidationSnapshotFixture(snapshot);

    expect(encoded.envelope.schemaVersion).toBe(4);
    expect(canonicalJsonSha256(encoded.envelope)).toBe(encoded.snapshotHash);
  });

  it('binds report and submission envelopes to their canonical hashes', async () => {
    const snapshot = createValidStoredValidationSnapshot();
    const snapshotHash = encodeValidationSnapshotFixture(snapshot).snapshotHash;
    const report = await runValidationRuleset({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshot,
      snapshotHash,
      registry: activeWorkshopValidationRuleset,
      entryContent: { read: () => Promise.reject(new Error('The fixture has no entry content')) },
    });
    if (report.status !== 'completed') throw new Error('Expected a completed report');
    const callerReport = structuredClone(report);
    const encodedReport = encodeValidationExecutionReport(callerReport);
    callerReport.rulesetVersion = 'caller-only-change';
    expect(encodedReport.envelope.data.rulesetVersion).toBe(report.rulesetVersion);
    if (encodedReport.envelope.data.status !== 'completed') {
      throw new Error('Expected an encoded completed report');
    }
    expect(canonicalJsonSha256(encodedReport.envelope))
      .toBe(encodedReport.reportHash);
    const callerEnvelope = structuredClone(encodedReport.envelope);
    const decodedReport = decodeValidationExecutionReport(callerEnvelope, encodedReport.reportHash);
    callerEnvelope.data.rulesetVersion = 'caller-only-change';
    expect(decodedReport.envelope).toEqual(encodedReport.envelope);
    expect(Object.isFrozen(decodedReport.envelope.data)).toBe(true);
    if (decodedReport.envelope.data.status === 'completed') {
      expect(Object.isFrozen(decodedReport.envelope.data.findings)).toBe(true);
    }
    const futureReport = { ...encodedReport.envelope, schemaVersion: 2 };
    expect(() => decodeValidationExecutionReport(futureReport, canonicalJsonSha256(futureReport)))
      .toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    const extendedReportEnvelope = {
      ...encodedReport.envelope,
      envelopeExtension: true,
      data: {
        ...encodedReport.envelope.data,
        reportExtension: true,
      },
    };
    const extendedReportHash = canonicalJsonSha256(extendedReportEnvelope);
    expect(decodeValidationExecutionReport(
      extendedReportEnvelope,
      extendedReportHash,
    ).envelope).toEqual(encodedReport.envelope);
    expect(() => decodeValidationExecutionReport(
      extendedReportEnvelope,
      encodedReport.reportHash,
    )).toThrow(expect.objectContaining({ code: 'REPORT_HASH_MISMATCH' }));

    const candidate = encodeSubmissionCandidate(snapshot);
    if (candidate === null) throw new Error('Expected valid submission projection');
    const content = structuredClone(candidate.data);
    const encodedContent = encodeSubmissionContent(content);
    expect(canonicalJsonSha256(encodedContent.envelope))
      .toBe(encodedContent.contentHash);
    const displayName = content.package.displayName;
    content.package.displayName = 'Changed caller-owned display name';
    expect(encodedContent.envelope.data.package.displayName).toBe(displayName);
    expect(() => {
      encodedContent.envelope.data.package.displayName = 'Cannot change signed content';
    }).toThrow(TypeError);
  });
});


