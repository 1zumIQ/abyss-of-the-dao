import { describe, expect, it } from 'vitest';

import {
  decodeCanonicalWorkshopRouteSegment,
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
  registryExactReleaseApiPath,
  registryPackageApiPath,
  registryPublisherApiPath,
  registryPublisherPackagesApiPath,
  registryReleaseHistoryApiPath,
  registryReleaseAssetsApiPath,
  registryReleaseEntriesApiPath,
  registryReleaseReadmeApiPath,
  registryReleaseReadmeRawApiPath,
  registryReleaseReadmeRawPathSchemaV1,
  registryReleaseRelationsApiPath,
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from './index';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;

describe('Workshop registry routes', () => {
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

  it('uses one canonical encoded package identity across API and page routes', () => {
    const encodedPackageId = encodeURIComponent(packageId);

    expect(registryPackageApiPath(packageId)).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}`,
    );
    expect(registryReleaseHistoryApiPath(packageId)).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases`,
    );
    expect(registryExactReleaseApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0`,
    );
    expect(registryReleaseReadmeApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/readme`,
    );
    expect(registryReleaseReadmeRawApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/readme/raw`,
    );
    expect(registryReleaseEntriesApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/entries`,
    );
    expect(registryReleaseAssetsApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/assets`,
    );
    expect(registryReleaseRelationsApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/relations`,
    );
    expect(workshopPackagePagePath(packageId)).toBe(
      `/workshop/packages/${encodedPackageId}`,
    );
    expect(workshopExactReleasePagePath(packageId, '10.2.0')).toBe(
      `/workshop/packages/${encodedPackageId}/releases/10.2.0`,
    );
    expect(registryPublisherApiPath(publisherId)).toBe(
      `/workshop/api/registry/publishers/${publisherId}`,
    );
    expect(registryPublisherPackagesApiPath(publisherId)).toBe(
      `/workshop/api/registry/publishers/${publisherId}/packages`,
    );
  });

  it('accepts only the exact canonical artifact route', () => {
    const path = registryArtifactDownloadApiPath(packageId, '10.2.0');
    expect(registryArtifactDownloadPathSchemaV1.parse(path)).toBe(path);

    for (const invalid of [
      `${path}?download=1`,
      `${path}/`,
      path.replace('%3A', '%3a'),
      '/workshop/api/registry/artifacts/snow-10.2.0',
      '/workshop/api/registry/packages/dlc%3Adaoyuan.snow/releases/latest/artifact',
    ]) {
      expect(registryArtifactDownloadPathSchemaV1.safeParse(invalid).success).toBe(false);
    }
  });

  it('accepts only the exact canonical raw README route', () => {
    const path = registryReleaseReadmeRawApiPath(packageId, '10.2.0');
    expect(registryReleaseReadmeRawPathSchemaV1.parse(path)).toBe(path);

    for (const invalid of [
      `${path}?download=1`,
      `${path}/`,
      path.replace('%3A', '%3a'),
      path.replace('/raw', ''),
      '/workshop/api/registry/packages/dlc%3Adaoyuan.snow/releases/latest/readme/raw',
    ]) {
      expect(registryReleaseReadmeRawPathSchemaV1.safeParse(invalid).success).toBe(false);
    }
  });
});
