import { describe, expect, it } from 'vitest';

import { WORKSHOP_CONTENT_LIMITS } from './workshop-content-text';
import {
  WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION,
  createWorkshopEntryIndexV1,
  decodeCanonicalWorkshopRouteSegment,
  workshopEntryIndexCodecV1,
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
  workshopPackagePagePath,
} from './workshop-entry-index';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
const firstEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const secondEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const workshopOrigin = 'https://workshop.example';

function createValidEnvelope() {
  return createWorkshopEntryIndexV1({
    revision: 7,
    workshopOrigin,
    entries: [
      {
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '10.2.0',
        entryId: secondEntryId,
        kind: 'worldbook',
        displayName: '雪原志',
        primaryKeys: ['雪原', '  雪原志  ', ''],
      },
      {
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '10.2.0',
        entryId: firstEntryId,
        kind: 'character',
        displayName: '雪女',
        primaryKeys: ['雪姬'],
      },
    ],
  });
}

describe('Workshop installed entry index protocol', () => {
  it('builds one canonical, sorted, deeply frozen current snapshot', () => {
    const envelope = createValidEnvelope();

    expect(envelope).toEqual({
      schemaVersion: WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION,
      data: {
        revision: 7,
        workshopOrigin,
        entries: [
          {
            packageId,
            packageDisplayName: '雪境奇谭',
            version: '10.2.0',
            entryId: firstEntryId,
            kind: 'character',
            displayName: '雪女',
            primaryKeys: ['雪姬'],
          },
          {
            packageId,
            packageDisplayName: '雪境奇谭',
            version: '10.2.0',
            entryId: secondEntryId,
            kind: 'worldbook',
            displayName: '雪原志',
            primaryKeys: ['雪原', '  雪原志  ', ''],
          },
        ],
      },
    });
    expect(workshopEntryIndexCodecV1.decode(envelope)).toEqual(envelope);
    expect(Object.isFrozen(envelope)).toBe(true);
    expect(Object.isFrozen(envelope.data)).toBe(true);
    expect(Object.isFrozen(envelope.data.entries)).toBe(true);
    expect(envelope.data.entries.every(Object.isFrozen)).toBe(true);
    expect(envelope.data.entries.every((entry) => Object.isFrozen(entry.primaryKeys)))
      .toBe(true);
  });

  it('rejects old, future, malformed, duplicate, and unsorted snapshots', () => {
    const envelope = createValidEnvelope();

    for (const schemaVersion of [0, 2]) {
      expect(workshopEntryIndexCodecV1.safeDecode({
        ...envelope,
        schemaVersion,
      }).success).toBe(false);
    }

    expect(workshopEntryIndexCodecV1.safeDecode({
      ...envelope,
      data: {
        ...envelope.data,
        workshopOrigin: `${workshopOrigin}/`,
      },
    }).success).toBe(false);

    expect(workshopEntryIndexCodecV1.safeDecode({
      ...envelope,
      data: {
        ...envelope.data,
        entries: envelope.data.entries.map(({
          packageDisplayName: _packageDisplayName,
          ...entry
        }) => entry),
      },
    }).success).toBe(false);

    expect(workshopEntryIndexCodecV1.safeDecode({
      ...envelope,
      data: {
        ...envelope.data,
        entries: envelope.data.entries.map(({ primaryKeys: _primaryKeys, ...entry }) => entry),
      },
    }).success).toBe(false);

    expect(() => createWorkshopEntryIndexV1({
      revision: 8,
      workshopOrigin,
      entries: [{
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '10.2.0',
        entryId: firstEntryId,
        kind: 'character',
        displayName: '雪女',
        primaryKeys: ['x'.repeat(WORKSHOP_CONTENT_LIMITS.keyword + 1)],
      }],
    })).toThrow();

    expect(() => createWorkshopEntryIndexV1({
      revision: 8,
      workshopOrigin,
      entries: [{
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '10.2.0',
        entryId: firstEntryId,
        kind: 'character',
        displayName: '雪女',
        primaryKeys: Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, () => '雪女'),
      }],
    })).toThrow();

    expect(workshopEntryIndexCodecV1.safeDecode({
      ...envelope,
      data: {
        ...envelope.data,
        entries: [...envelope.data.entries].reverse(),
      },
    }).success).toBe(false);

    expect(workshopEntryIndexCodecV1.safeDecode({
      ...envelope,
      data: {
        ...envelope.data,
        entries: [envelope.data.entries[0], envelope.data.entries[0]],
      },
    }).success).toBe(false);

  });

  it('strips unknown same-version fields without exposing retired URLs', () => {
    const envelope = createValidEnvelope();
    const decoded = workshopEntryIndexCodecV1.decode({
      ...envelope,
      rootUnknown: true,
      data: {
        ...envelope.data,
        dataUnknown: true,
        entries: envelope.data.entries.map((entry) => ({
          ...entry,
          href: 'https://evil.example/workshop',
          embedHref: 'https://evil.example/workshop/embed',
          privateBody: 'not public',
        })),
      },
    });

    expect(decoded).toEqual(envelope);
    expect(decoded.data.entries.every((entry) => (
      !('href' in entry)
      && !('embedHref' in entry)
      && !('privateBody' in entry)
    ))).toBe(true);
  });

  it('accepts only a canonical HTTP(S) origin when projecting entries', () => {
    for (const invalidOrigin of [
      'https://workshop.example/',
      'https://user@workshop.example',
      'https://workshop.example/path',
      'file:///tmp/workshop',
    ]) {
      expect(() => createWorkshopEntryIndexV1({
        revision: 1,
        workshopOrigin: invalidOrigin,
        entries: [],
      })).toThrow();
    }

    expect(createWorkshopEntryIndexV1({
      revision: 1,
      workshopOrigin: 'http://localhost:3000',
      entries: [],
    }).data.entries).toEqual([]);
  });
});

describe('Workshop shared routes', () => {
  it('decodes exactly one canonical dynamic-route segment layer', () => {
    expect(decodeCanonicalWorkshopRouteSegment(packageId)).toBe(packageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(packageId),
    )).toBe(packageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(encodeURIComponent(packageId)),
    )).toBe(encodeURIComponent(packageId));
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(packageId).replace('%3A', '%3a'),
    )).toBeNull();
    expect(decodeCanonicalWorkshopRouteSegment('%E0%A4%A')).toBeNull();
  });

  it('builds the unchanged canonical package, release, and modal paths', () => {
    const encodedPackageId = encodeURIComponent(packageId);

    expect(workshopPackagePagePath(packageId)).toBe(
      `/workshop/packages/${encodedPackageId}`,
    );
    expect(workshopExactReleasePagePath(packageId, '10.2.0')).toBe(
      `/workshop/packages/${encodedPackageId}/releases/10.2.0`,
    );
    expect(workshopModalEntryEmbedPath(
      packageId,
      '10.2.0',
      firstEntryId,
    )).toBe(
      `/workshop/embed/packages/${encodedPackageId}/releases/10.2.0/entries/${firstEntryId}`,
    );
  });
});
