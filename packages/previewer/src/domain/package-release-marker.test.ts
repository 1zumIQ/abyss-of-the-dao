import { describe, expect, it } from 'vitest';

import { formatWorkshopManagedEntryMarkerV1 } from '@daoyuan/domain/tavern';

import {
  packageReleaseMarkerSchema,
  safeParsePackageReleaseMarker,
  type PackageReleaseMarker,
} from './package-release-marker';

const DLC_PACKAGE_ID = 'dlc:daoyuan.classic_expansion';
const MOD_PACKAGE_ID = `mod:pub_v1_${'a'.repeat(32)}.community_expansion`;
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const SECOND_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const HASH_PREFIX = '0123456789abcdef';

function markerText(input: Readonly<{
  namespace?: 'DLC' | 'MOD';
  title?: string;
  version?: string;
  packageId?: string;
  artifactSha256Prefix?: string;
  entryId?: string;
}> = {}): string {
  return `[${input.namespace ?? 'DLC'}][${input.title ?? '经典扩展'}]`
    + `[${input.version ?? '1.2.3'}]`
    + `[${input.packageId ?? DLC_PACKAGE_ID}#${input.artifactSha256Prefix ?? HASH_PREFIX}]`
    + `[${input.entryId ?? ENTRY_ID}]`;
}

function parsed(text: string): PackageReleaseMarker {
  const result = safeParsePackageReleaseMarker(text);
  if (!result.success) throw result.error;
  return result.data;
}

/** The marker as an apply writes it. */
const writtenMarker = ({ title, entryId, identity }: PackageReleaseMarker) => (
  formatWorkshopManagedEntryMarkerV1({ title, entryId, ...identity })
);

describe('PackageRelease marker', () => {
  it.each([
    {
      text: markerText(),
      packageType: 'dlc' as const,
      packageId: DLC_PACKAGE_ID,
      title: '经典扩展',
    },
    {
      text: markerText({
        namespace: 'MOD',
        title: 'Community Expansion',
        packageId: MOD_PACKAGE_ID,
      }),
      packageType: 'mod' as const,
      packageId: MOD_PACKAGE_ID,
      title: 'Community Expansion',
    },
  ])('parses a strict $packageType marker into display and identity data', ({
    text,
    packageType,
    packageId,
    title,
  }) => {
    expect(parsed(text)).toEqual({
      title,
      identity: {
        packageType,
        packageId,
        version: '1.2.3',
        artifactSha256Prefix: HASH_PREFIX,
      },
      entryId: ENTRY_ID,
    });
  });

  it('keeps the human title outside machine identity', () => {
    const first = parsed(markerText({ title: '旧标题' }));
    const renamed = parsed(markerText({ title: '新标题' }));

    expect(first.identity).toEqual(renamed.identity);
    expect(first.title).not.toBe(renamed.title);
  });

  it('gives entries from the same release one aggregatable release identity', () => {
    const first = parsed(markerText());
    const second = parsed(markerText({ entryId: SECOND_ENTRY_ID }));

    expect(first.identity).toEqual(second.identity);
    expect(first.entryId).not.toBe(second.entryId);
  });

  it.each([
    markerText(),
    markerText({
      namespace: 'MOD',
      title: 'Community Expansion',
      version: '0.0.0',
      packageId: MOD_PACKAGE_ID,
      artifactSha256Prefix: 'fedcba9876543210',
    }),
  ])('round-trips parse and format without normalization: %s', (text) => {
    expect(writtenMarker(parsed(text))).toBe(text);
  });

  it('accepts the existing package-title maximum exactly', () => {
    const text = markerText({ title: 'x'.repeat(120) });

    expect(writtenMarker(parsed(text))).toBe(text);
  });

  it.each([
    '',
    'prefix[DLC][经典扩展][1.2.3][dlc:daoyuan.classic_expansion#0123456789abcdef]'
      + `[${ENTRY_ID}]`,
    `${markerText()}suffix`,
    `${markerText()}\n`,
    `${markerText()}\r\n`,
    `\n${markerText()}`,
    '[DLC][经典扩展][1.2.3]'
      + `[${DLC_PACKAGE_ID}#${HASH_PREFIX}]`,
    `${markerText()}[extra]`,
    markerText().replace('[DLC][', '[DLC] ['),
    markerText().replace('[DLC]', '[dlc]'),
    markerText().replace('[DLC]', '[ DLC]'),
    markerText().replace('[经典扩展]', '[]'),
    markerText().replace('[经典扩展]', '[经典[扩展]'),
    markerText().replace(`[${DLC_PACKAGE_ID}#${HASH_PREFIX}]`, `[${DLC_PACKAGE_ID}]`),
    markerText().replace('#0123456789abcdef', '##0123456789abcdef'),
  ])('rejects malformed or non-contiguous structure: %s', (text) => {
    expect(safeParsePackageReleaseMarker(text).success).toBe(false);
  });

  it.each([
    '1.2',
    '1.2.3.4',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    'v1.2.3',
    '1.2.3-alpha.1',
    '1.2.3+build.1',
    ' 1.2.3',
    '1.2.3 ',
  ])('rejects non-canonical or non-stable SemVer: %s', (version) => {
    expect(safeParsePackageReleaseMarker(markerText({ version })).success).toBe(false);
  });

  it.each([
    'dlc:daoyuan.Classic',
    'dlc:daoyuan.classic-expansion',
    'dlc:other.classic_expansion',
    'mod:pub_v0_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.community_expansion',
    'mod:pub_v1_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.community_expansion',
    'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    `${MOD_PACKAGE_ID}.trailing`,
  ])('rejects an invalid full package ID: %s', (packageId) => {
    expect(safeParsePackageReleaseMarker(markerText({ packageId })).success).toBe(false);
  });

  it.each([
    markerText({ namespace: 'DLC', packageId: MOD_PACKAGE_ID }),
    markerText({ namespace: 'MOD', packageId: DLC_PACKAGE_ID }),
  ])('rejects a namespace that disagrees with packageId: %s', (text) => {
    expect(safeParsePackageReleaseMarker(text).success).toBe(false);
  });

  it.each([
    '0123456789abcde',
    '0123456789abcdef0',
    '0123456789ABCDEf',
    '0123456789abcdeg',
    '0'.repeat(64),
  ])('rejects a non-lowercase-16hex artifact prefix: %s', (artifactSha256Prefix) => {
    expect(safeParsePackageReleaseMarker(markerText({ artifactSha256Prefix })).success)
      .toBe(false);
  });

  it.each([
    'entry_01890d57-02d8-4cc1-98a1-123456789abc',
    'entry_01890d57-02d8-7cc1-78a1-123456789abc',
    'ENTRY_01890d57-02d8-7cc1-98a1-123456789abc',
    'daoyuan.worldbook.example',
    `${ENTRY_ID}suffix`,
  ])('rejects an invalid stable Workshop entry ID: %s', (entryId) => {
    expect(safeParsePackageReleaseMarker(markerText({ entryId })).success).toBe(false);
  });

  it.each([
    ' title',
    'title ',
    'bad[title',
    'bad]title',
    'e\u0301',
    'x'.repeat(121),
    'lone high \uD800',
  ])('rejects a title outside the existing PackageRelease title contract: %s', (title) => {
    expect(safeParsePackageReleaseMarker(markerText({ title })).success).toBe(false);
  });

  it('fails closed for non-string parser input', () => {
    expect(safeParsePackageReleaseMarker(null).success).toBe(false);
    expect(safeParsePackageReleaseMarker({ marker: markerText() }).success).toBe(false);
  });

  it('rejects invalid structured formatter input instead of emitting ambiguous text', () => {
    const marker: PackageReleaseMarker = {
      title: '经典扩展',
      identity: {
        packageType: 'mod',
        packageId: DLC_PACKAGE_ID,
        version: '1.2.3',
        artifactSha256Prefix: HASH_PREFIX,
      },
      entryId: ENTRY_ID,
    };

    expect(packageReleaseMarkerSchema.safeParse(marker).success).toBe(false);
  });

  it('rejects additive fields in structured marker data', () => {
    const marker = parsed(markerText());

    expect(packageReleaseMarkerSchema.safeParse({
      ...marker,
      futureField: true,
    }).success).toBe(false);
    expect(packageReleaseMarkerSchema.safeParse({
      ...marker,
      identity: { ...marker.identity, futureField: true },
    }).success).toBe(false);
  });

  it('does not invent an escaping form for brackets in titles', () => {
    const marker = parsed(markerText());

    expect(packageReleaseMarkerSchema.safeParse({
      ...marker,
      title: 'bad[title]',
    }).success).toBe(false);
  });
});
