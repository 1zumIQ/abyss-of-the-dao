import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { composeRegistryBootstrapBaseV1 } from '../src/server/publication/index-composer';

const PACKAGE_COUNT = 220;
const RELEASES_PER_PACKAGE = 4;
const PUBLISHER_COUNT = 40;

const hex = (value: number, length: number) => value.toString(16).padStart(length, '0');
const recordId = (index: number) => `018f0000-0000-7000-8000-${hex(index + 1, 12)}`;
const publisherIdOf = (index: number) => `pub_v1_${hex(index + 1, 32)}`;

function release(packageIndex: number, version: string, sharedThumbnail: boolean) {
  const record = recordId(packageIndex);
  const thumbnailSha256 = hex(packageIndex + 1, 64);
  return {
    version,
    availability: 'available',
    // CJK copy, as in the shipped catalog, makes the Index text two-byte.
    displayName: `道渊世界书扩展${packageIndex}`,
    summary: '完善气运与人物玩法体验，带着伙伴勇闯玄天界吧。游玩介绍、脚本下载等请看说明文档。',
    tags: ['character', 'gameplay', 'utility'],
    publishedAt: '2026-11-17T14:29:06.275Z',
    contentVersion: 2,
    counts: {
      openingPresets: 0, dependencies: 1, conflicts: 0, worldbookEntries: 8, characterEntries: 1,
      regexEntries: 1, scriptEntries: 1, styles: 0, assets: 3,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    thumbnail: {
      pathname: sharedThumbnail
        ? `packages/${record}/assets/${thumbnailSha256}.webp`
        : `packages/${record}/releases/${version}/assets/${thumbnailSha256}.webp`,
      sha256: thumbnailSha256,
      byteLength: 1_914_722,
      mediaType: 'image/webp',
      width: 1_672,
      height: 941,
      blurDataURL: `data:image/webp;base64,${'A'.repeat(120)}`,
    },
    releaseDocument: {
      pathname: `packages/${record}/releases/${version}/release-document.json`,
      sha256: hex(packageIndex * 16 + Number(version.at(-1)), 64),
      byteLength: 33_800,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: hex(packageIndex * 16 + Number(version.at(-1)) + 8, 64),
      byteLength: 37_772,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  };
}

/**
 * A synthetic Index shaped like the shipped catalog: every published
 * CardManifest and a few hundred MOD packages of CJK copy, about 2.6 MB of
 * canonical bytes. No catalog data beyond the Git-owned manifests is used.
 */
export async function createProductionSizedRegistryIndex() {
  const cardManifests = (await Promise.all(CARD_MANIFEST_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot))).map(({ published }) => published.data);
  const packages = Array.from({ length: PACKAGE_COUNT }, (_, packageIndex) => {
    const publisherId = publisherIdOf(packageIndex % PUBLISHER_COUNT);
    return {
      packageId: `mod:${publisherId}.memory_fixture_${packageIndex}`,
      type: 'mod',
      availability: 'available',
      publisher: { publisherId, currentDisplayName: `发布者${packageIndex % PUBLISHER_COUNT}`, currentAvatarUrl: null },
      releases: Array.from({ length: RELEASES_PER_PACKAGE }, (_, releaseIndex) => release(
        packageIndex,
        `1.0.${RELEASES_PER_PACKAGE - 1 - releaseIndex}`,
        packageIndex % 2 === 0,
      )),
    };
  });
  const { verifiedIndex } = await composeRegistryBootstrapBaseV1({ cardManifests, packages });
  return verifiedIndex;
}
