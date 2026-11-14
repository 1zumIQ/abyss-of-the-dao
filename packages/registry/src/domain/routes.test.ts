import { registryArtifactDownloadApiPath, registryArtifactDownloadPathSchemaV1 } from '@daoyuan/domain/registry/artifact-download';
import { describe, expect, it } from 'vitest';
import { workshopExactReleasePagePath, workshopPackagePagePath } from '@daoyuan/content/workshop-identity';

import {
  registryReleaseHistoryApiPath,
  registryReleaseReadmeRawApiPath,
  registryReleaseReadmeRawPathSchemaV1,
} from './routes';
import { workshopEntryPreviewApiPath } from './preview-route';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

describe('Workshop registry routes', () => {
  it('uses one canonical encoded package identity across API and page routes', () => {
    const encodedPackageId = encodeURIComponent(packageId);

    expect(registryReleaseHistoryApiPath(packageId)).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases`,
    );
    expect(registryReleaseReadmeRawApiPath(packageId, '10.2.0')).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0/readme/raw`,
    );
    expect(workshopPackagePagePath(packageId)).toBe(
      `/workshop/packages/${encodedPackageId}`,
    );
    expect(workshopExactReleasePagePath(packageId, '10.2.0')).toBe(
      `/workshop/packages/${encodedPackageId}/releases/10.2.0`,
    );
    expect(workshopEntryPreviewApiPath({
      packageId, version: '10.2.0', entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
    })).toBe(
      `/workshop/api/registry/packages/${encodedPackageId}/releases/10.2.0`
        + '/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc/preview',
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
