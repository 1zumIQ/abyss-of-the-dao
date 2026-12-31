import { describe, expect, it } from 'vitest';

import { dymodArchiveContainerByteLength } from '@daoyuan/domain/dymod/archive-profile';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { WORKSHOP_ENTRY_PATCH_LIMITS } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_LOCAL_JSON_MAX_ENTRIES } from '@daoyuan/domain/mod-content';
import { REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES } from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '@daoyuan/domain/tavern';

const MiB = 1024 * 1024;

/**
 * The script capacity chain: one entry, the package that contains it, the
 * ReleaseDocument that restates it and the installation that transfers it. A
 * stage never admits less than the stage before it releases, so no smaller
 * downstream limit can reject a release an upstream stage accepted.
 */
describe('script entry, package and installation capacity chain', () => {
  const limits = WORKSHOP_DYMOD_LIMITS;

  it('admits a package of one maximal entry with its README and styles', () => {
    expect(limits.payloadBytes).toBeGreaterThanOrEqual(
      limits.entryDocumentBytes + limits.readmeBytes + limits.cssBytes,
    );
    expect(limits.entryDocumentBytes).toBeGreaterThan(1 * MiB);
  });

  it('keeps the uncompressed and compressed archive budgets above the payload', () => {
    // The manifest and the payload share the total; neither alone may exhaust it.
    expect(limits.totalUncompressedBytes).toBeGreaterThan(limits.payloadBytes);
    expect(limits.totalUncompressedBytes).toBeGreaterThan(limits.manifestBytes);
    // An archive full of entry documents fits its container beside every content byte.
    const paths = Array.from({ length: limits.archiveEntries }, () => (
      'characters/entry_01890d57-02d8-7cc1-98a1-123456789abc.json'
    ));
    expect(limits.artifactBytes)
      .toBeGreaterThanOrEqual(limits.totalUncompressedBytes + dymodArchiveContainerByteLength(paths));
  });

  it('holds the largest Tavern JSON import in one release', () => {
    expect(limits.archiveEntries).toBeGreaterThan(WORKSHOP_LOCAL_JSON_MAX_ENTRIES);
  });

  it('lets a patch copy as much as the largest entry document holds', () => {
    expect(WORKSHOP_ENTRY_PATCH_LIMITS.copiedBytes).toBe(limits.entryDocumentBytes);
  });

  it('lets the ReleaseDocument restate every payload file and still preview', () => {
    expect(limits.releaseDocumentBytes).toBe(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES);
    expect(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES).toBeGreaterThanOrEqual(limits.payloadBytes);
    expect(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES).toBeLessThanOrEqual(limits.totalUncompressedBytes);
    // The browser memory gate admits several maximal documents, not only one.
    expect(Math.floor(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / RELEASE_DOCUMENT_MAX_CANONICAL_BYTES))
      .toBeGreaterThanOrEqual(8);
  });

  it('transfers an installation of several maximal artifacts', () => {
    const aggregate = WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes;
    expect(Math.floor(aggregate / limits.artifactBytes)).toBeGreaterThanOrEqual(8);
  });
});
