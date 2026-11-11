import { describe, expect, it } from 'vitest';

import {
  isWorkshopEntryPath,
  isWorkshopLoreCategorySegment,
  parseWorkshopEntrySegment,
  parseWorkshopPackageSegment,
  workshopEntryPath,
  workshopPackageLoreCategoryPath,
  workshopPackageLorePath,
  workshopPackagePagePath,
  workshopPackagePath,
} from '@daoyuan/content/wiki-dataset/routes';

const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:pub_v1_${'0123456789abcdef'.repeat(2)}.sky_city`;
const entryUuid = '0198c0de-0000-7000-8000-000000000001';

describe('Workshop Wiki routes', () => {
  it.each([dlcPackageId, modPackageId])('round-trips the package ID %s through its list routes', (packageId) => {
    const segment = encodeURIComponent(packageId);
    expect(workshopPackagePath(packageId)).toBe(`/packages/${segment}`);
    expect(workshopPackageLorePath(packageId)).toBe(`/packages/${segment}/lore`);
    expect(workshopPackagePagePath(packageId)).toBe(`/workshop/packages/${segment}`);
    // Route params may arrive with their one canonical encoding layer or decoded.
    expect(parseWorkshopPackageSegment(segment)).toBe(packageId);
    expect(parseWorkshopPackageSegment(packageId)).toBe(packageId);
  });

  it('links to the same encoded package ID as the Workshop package page', () => {
    expect(workshopPackagePath(dlcPackageId)).toBe('/packages/dlc%3Adaoyuan.template_character');
    expect(workshopPackagePagePath(dlcPackageId)).toBe('/workshop/packages/dlc%3Adaoyuan.template_character');
  });

  it.each([
    '',
    'v55',
    'lore',
    'dlc:daoyuan.Template',
    'mod:author.pack',
    'dlc%3adaoyuan.template_character',
    'dlc%253Adaoyuan.template_character',
    'dlc%3Adaoyuan.template_character%2Flore',
    '%E0%A4%A',
  ])('rejects the package segment %j', (segment) => {
    expect(parseWorkshopPackageSegment(segment)).toBeNull();
  });

  it('round-trips open Lore categories, including slashes and the escape', () => {
    for (const category of ['宗门', 'Places / Cities', 'a~2Fb', '50%']) {
      const path = workshopPackageLoreCategoryPath(dlcPackageId, category);
      const segment = path.split('/').at(-1)!;
      expect(path.startsWith('/packages/dlc%3Adaoyuan.template_character/lore/')).toBe(true);
      expect(isWorkshopLoreCategorySegment(segment, category)).toBe(true);
      expect(isWorkshopLoreCategorySegment(decodeURIComponent(segment), category)).toBe(true);
    }
    expect(isWorkshopLoreCategorySegment('Places%20%2F%20Cities', 'Places / Cities')).toBe(false);
    expect(isWorkshopLoreCategorySegment('宗门', '势力')).toBe(false);
  });

  it('addresses Workshop entries by their bare UUID under a workshop segment', () => {
    const entryId = `workshop:${entryUuid}`;
    expect(workshopEntryPath('character', entryId)).toBe(`/characters/workshop/${entryUuid}`);
    expect(workshopEntryPath('lore', entryId)).toBe(`/lore/workshop/${entryUuid}`);
    expect(parseWorkshopEntrySegment(entryUuid)).toBe(entryId);
    expect(isWorkshopEntryPath(`/characters/workshop/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath(`/lore/workshop/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath(`/v55/characters/${entryUuid}`)).toBe(false);
    expect(() => workshopEntryPath('character', 'wiki:42')).toThrow(RangeError);
  });

  it.each([entryUuid.toUpperCase(), `workshop:${entryUuid}`, '42', `${entryUuid}x`])(
    'rejects the entry segment %j',
    (segment) => {
      expect(parseWorkshopEntrySegment(segment)).toBeNull();
    },
  );

  it('never produces a route under the Workshop Worker prefix', () => {
    const paths = [
      workshopPackagePath(modPackageId),
      workshopPackageLorePath(modPackageId),
      workshopPackageLoreCategoryPath(modPackageId, 'workshop'),
      workshopEntryPath('character', `workshop:${entryUuid}`),
      workshopEntryPath('lore', `workshop:${entryUuid}`),
    ];
    for (const path of paths) expect(path).not.toMatch(/^\/workshop(?:\/|$)/u);
  });
});
