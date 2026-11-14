import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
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
    expect(limits.totalUncompressedBytes).toBe(limits.payloadBytes + limits.manifestBytes);
    // A stored ZIP adds a local header, a directory record and two copies of each path.
    const containerOverhead = limits.archiveEntries * (30 + 46 + 2 * limits.pathBytes) + 22;
    expect(limits.artifactBytes).toBeGreaterThanOrEqual(limits.totalUncompressedBytes + containerOverhead);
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
    expect(aggregate).toBeGreaterThanOrEqual(limits.artifactBytes);
    expect(Math.floor(aggregate / limits.artifactBytes)).toBeGreaterThanOrEqual(8);
  });
});
