import { describe, expect, it } from 'vitest';

import {
  decodeCanonicalWorkshopRouteSegment,
  isDerivedWorkshopPackageIdentity,
  isWorkshopPackageIdOfPublisher,
  WORKSHOP_ASSET_ID_PATTERN,
  WORKSHOP_EMBED_ERROR_PATH,
  WORKSHOP_EMBED_NOT_FOUND_PATH,
  WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH,
  WORKSHOP_OPENING_PRESETS_EMBED_PATH,
  WORKSHOP_PACKAGE_ID_PATTERN,
  WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN,
  WORKSHOP_PACKAGE_TYPES,
  WORKSHOP_RELEASE_ENTRY_ID_PATTERN,
  workshopAssetId,
  workshopAssetUuid,
  workshopDlcPackageId,
  workshopEntryId,
  workshopEntryUuid,
  workshopExactReleasePagePath,
  workshopModPackageId,
  workshopModalEntryEmbedPath,
  workshopPackageLocalNameOf,
  workshopPackageNameOf,
  workshopPackagePagePath,
  workshopPackageTypeOf,
  workshopPublisherIdAbbreviation,
  workshopPublisherIdOf,
} from './index';
import { zoneOfPathname } from '@daoyuan/content/zones';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:${publisherId}.snow`;

describe('Workshop package types', () => {
  it('lists MOD before DLC and cannot be changed at runtime', () => {
    expect(WORKSHOP_PACKAGE_TYPES).toEqual(['mod', 'dlc']);
    expect(Object.isFrozen(WORKSHOP_PACKAGE_TYPES)).toBe(true);
  });

  it('reads only the namespace and names no type for other values', () => {
    expect(workshopPackageTypeOf('dlc:')).toBe('dlc');
    expect(workshopPackageTypeOf('mod:not a name')).toBe('mod');
    for (const value of ['', 'daoyuan.core', 'dlc', 'DLC:daoyuan.x', ' mod:x', 'pub:x', 'mods:x']) {
      expect(workshopPackageTypeOf(value)).toBeUndefined();
    }
  });
});

describe('Release entry and asset IDs', () => {
  const uuid = '01890d57-02d8-7cc1-98a1-123456789abc';

  it('names a stored UUID in documents and reads it back', () => {
    expect(workshopEntryId(uuid)).toBe(`entry_${uuid}`);
    expect(workshopAssetId(uuid)).toBe(`asset_${uuid}`);
    expect(workshopEntryUuid(`entry_${uuid}`)).toBe(uuid);
    expect(workshopAssetUuid(`asset_${uuid}`)).toBe(uuid);
  });

  it('accepts only its own prefix over a lowercase UUIDv7', () => {
    expect(WORKSHOP_ASSET_ID_PATTERN.test(`asset_${uuid}`)).toBe(true);
    expect(WORKSHOP_RELEASE_ENTRY_ID_PATTERN.test(`asset_${uuid}`)).toBe(false);
    for (const value of [uuid, `entry_${uuid}`, `asset_${uuid.toUpperCase()}`, `asset_${uuid.replace('-7', '-4')}`, `asset_${uuid}\n`]) {
      expect(WORKSHOP_ASSET_ID_PATTERN.test(value)).toBe(false);
    }
  });
});

describe('Workshop package names', () => {
  it('takes lowercase words joined by single underscores as a local name', () => {
    for (const value of ['snow', 'snow_theme', 'v2', 'a1_b2_c3']) {
      expect(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN.test(value)).toBe(true);
    }
    for (const value of ['', 'Snow', '1snow', 'snow-theme', '_snow', 'snow_', 'snow__theme', 'snow.theme']) {
      expect(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN.test(value)).toBe(false);
    }
  });

  it('caps only a new local name, so the ID patterns keep accepting longer ones', () => {
    expect(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH).toBe(64);
    const longer = 's'.repeat(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH + 1);
    expect(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN.test(longer)).toBe(true);
    expect(WORKSHOP_PACKAGE_ID_PATTERN.test(workshopDlcPackageId(longer))).toBe(true);
    expect(WORKSHOP_PACKAGE_ID_PATTERN.test(workshopModPackageId(publisherId, longer))).toBe(true);
  });

  it('composes an ID from its local name and splits it back', () => {
    expect(workshopDlcPackageId('template_character')).toBe(dlcPackageId);
    expect(workshopModPackageId(publisherId, 'snow')).toBe(modPackageId);
    expect(workshopPackageNameOf(dlcPackageId)).toBe('daoyuan.template_character');
    expect(workshopPackageNameOf(modPackageId)).toBe(`${publisherId}.snow`);
    expect(workshopPublisherIdOf(modPackageId)).toBe(publisherId);
    expect(workshopPackageLocalNameOf(dlcPackageId)).toBe('template_character');
    expect(workshopPackageLocalNameOf(modPackageId)).toBe('snow');
    expect(workshopPublisherIdAbbreviation('pub_v1_0c5522ff738a00000000000000001234')).toBe('pub_v1_0c55…1234');
  });

  it('binds a MOD ID to the publisher that begins its name', () => {
    const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;
    expect(isWorkshopPackageIdOfPublisher(modPackageId, publisherId)).toBe(true);
    expect(isWorkshopPackageIdOfPublisher(modPackageId, otherPublisherId)).toBe(false);
    expect(isWorkshopPackageIdOfPublisher(`mod:${publisherId}`, publisherId)).toBe(false);
    expect(isWorkshopPackageIdOfPublisher(`dlc:${publisherId}.snow`, publisherId)).toBe(false);
  });

  it('accepts a stated identity only when its ID derives from its type, name and publisher', () => {
    expect(isDerivedWorkshopPackageIdentity({
      type: 'dlc', id: dlcPackageId, name: 'daoyuan.template_character',
    })).toBe(true);
    expect(isDerivedWorkshopPackageIdentity({
      type: 'mod', id: modPackageId, name: `${publisherId}.snow`, publisherId,
    })).toBe(true);
    expect(isDerivedWorkshopPackageIdentity({
      type: 'dlc', id: 'dlc:daoyuan.other', name: 'daoyuan.template_character',
    })).toBe(false);
    expect(isDerivedWorkshopPackageIdentity({
      type: 'mod', id: `dlc:${publisherId}.snow`, name: `${publisherId}.snow`, publisherId,
    })).toBe(false);
    expect(isDerivedWorkshopPackageIdentity({
      type: 'mod', id: modPackageId, name: `${publisherId}.snow`, publisherId: `pub_v1_${'b'.repeat(32)}`,
    })).toBe(false);
  });
});

describe('Workshop routes other zones use', () => {
  it('decodes exactly one canonical dynamic-route segment layer', () => {
    expect(decodeCanonicalWorkshopRouteSegment(modPackageId)).toBe(modPackageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(modPackageId),
    )).toBe(modPackageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(encodeURIComponent(modPackageId)),
    )).toBe(encodeURIComponent(modPackageId));
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(modPackageId).replace('%3A', '%3a'),
    )).toBeNull();
    expect(decodeCanonicalWorkshopRouteSegment('%E0%A4%A')).toBeNull();
  });

  it('links to the Workshop package page with the same encoded package ID', () => {
    expect(workshopPackagePagePath(dlcPackageId)).toBe('/workshop/packages/dlc%3Adaoyuan.template_character');
    expect(workshopPackagePagePath(modPackageId)).toBe(`/workshop/packages/${encodeURIComponent(modPackageId)}`);
    expect(zoneOfPathname(workshopPackagePagePath(dlcPackageId))).toBe('workshop');
  });

  it('builds the unchanged canonical release and entry embed paths', () => {
    const encodedPackageId = encodeURIComponent(modPackageId);
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

    expect(workshopExactReleasePagePath(modPackageId, '10.2.0')).toBe(
      `/workshop/packages/${encodedPackageId}/releases/10.2.0`,
    );
    expect(workshopModalEntryEmbedPath(modPackageId, '10.2.0', entryId)).toBe(
      `/workshop/embed/packages/${encodedPackageId}/releases/10.2.0/entries/${entryId}`,
    );
  });

  it('keeps the shipped embed paths in the Workshop zone', () => {
    expect(WORKSHOP_OPENING_PRESETS_EMBED_PATH).toBe('/workshop/embed/opening-presets');
    expect(WORKSHOP_EMBED_NOT_FOUND_PATH).toBe('/workshop/embed/not-found');
    expect(WORKSHOP_EMBED_ERROR_PATH).toBe('/workshop/embed/error');
    expect(zoneOfPathname(WORKSHOP_OPENING_PRESETS_EMBED_PATH)).toBe('workshop');
  });
});
