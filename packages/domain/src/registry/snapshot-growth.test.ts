import { describe, expect, it, vi } from 'vitest';

import { cardManifestCodec } from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { REGISTRY_INDEX_MAX_CANONICAL_BYTES } from './authority';
import {
  encodeVerifiedRegistryIndex,
  type RegistryAvailablePackageReleaseV6,
  type RegistryIndex,
} from './snapshot-index';
import { RegistryIndexSchemaVersion } from './snapshot-common';
import { verifyRegistryIndexCanonicalBytes } from './snapshot-verification';

// Registering a real series needs a published card, so later ones are borrowed from 5.2.0.
vi.mock('@daoyuan/content/versioning/cards', async (importOriginal) => {
  const cards = await importOriginal<typeof import('@daoyuan/content/versioning/cards')>();
  return {
    ...cards,
    getCardManifestRegistration: (coreVersion: string) => (
      cards.getCardManifestRegistration(coreVersion.startsWith('5.2.') ? '5.2.0' : coreVersion)
    ),
  };
});

const publisherId = `pub_v1_${'a'.repeat(32)}`;

function release(recordId: string, version: string, summary = 'Growth fixture'): RegistryAvailablePackageReleaseV6 {
  return {
    version, availability: 'available', displayName: 'Growth fixture', summary, tags: ['story'],
    publishedAt: '2026-09-13T00:00:00.000Z', contentVersion: 1,
    counts: {
      dependencies: 1, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 0,
      scriptEntries: 0, styles: 0, assets: 0, openingPresets: 200,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' }, conflicts: {}, thumbnail: null,
    artifact: { sha256: 'b'.repeat(64), byteLength: 512, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
    releaseDocument: {
      pathname: `packages/${recordId}/releases/${version}/release-document.json`,
      sha256: 'c'.repeat(64), byteLength: 256, mediaType: 'application/json',
    },
  };
}

function modPackage(index: number, versions: readonly string[], summary?: string): RegistryIndex['packages'][number] {
  const suffix = String(index).padStart(12, '0');
  return {
    packageId: `mod:${publisherId}.growth_${suffix}`, type: 'mod', availability: 'available',
    publisher: { publisherId, currentDisplayName: 'Growth fixture', currentAvatarUrl: null },
    releases: versions.map(version => release(`018f0000-0000-7000-8000-${suffix}`, version, summary)),
  };
}

const registryIndex = (data: Partial<Pick<RegistryIndex, 'cardManifests' | 'packages'>>): RegistryIndex => ({
  schemaVersion: RegistryIndexSchemaVersion,
  openingDirectory: {
    pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`,
    sha256: 'a'.repeat(64), byteLength: 128,
  },
  cardManifests: [], packages: [], ...data,
});

const history = (length: number) => Array.from({ length }, (_, index) => `${length - index}.0.0`);

describe('Registry Index growth', () => {
  it.each([
    ['65 CardManifests', () => {
      const manifest = cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE).data;
      return { cardManifests: Array.from({ length: 65 }, (_, index) => ({
        ...manifest,
        coreVersion: `5.2.${index}`,
        source: { ...manifest.source, formalName: `${manifest.source.formalName} ${index}` },
      })) };
    }],
    ['a package with 257 releases', () => ({ packages: [modPackage(0, history(257))] })],
    ['a package with 10,001 releases', () => ({ packages: [modPackage(0, history(10_001))] })],
    ['10,001 packages of one release', () => ({
      packages: Array.from({ length: 10_001 }, (_, index) => modPackage(index, ['1.0.0'])),
    })],
  ])('publishes and verifies %s', async (_name, data) => {
    const index = registryIndex(data());

    const { identity } = await encodeVerifiedRegistryIndex(index);

    const verified = await verifyRegistryIndexCanonicalBytes(identity.bytes, identity);
    expect(verified.current.packages).toEqual(index.packages);
    expect(verified.current.cardManifests.map(({ coreVersion }) => coreVersion))
      .toEqual(index.cardManifests.map(({ coreVersion }) => coreVersion));
  }, 30_000);

  it('rejects an Index over the canonical byte budget', async () => {
    const summary = '道'.repeat(120);
    // Each release takes more than 500 bytes.
    const releases = Math.ceil(REGISTRY_INDEX_MAX_CANONICAL_BYTES / 500);

    await expect(encodeVerifiedRegistryIndex(registryIndex({ packages: [modPackage(0, history(releases), summary)] })))
      .rejects.toMatchObject({ reason: 'byte-limit-exceeded' });
  }, 30_000);
});
