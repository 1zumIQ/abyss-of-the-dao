import semver from 'semver';
import { describe, expect, it } from 'vitest';

import {
  IMAGE_NAME_MAX_LENGTH as publicImageNameMaxLength,
} from '@daoyuan/content/images';
import {
  IMAGE_NAME_MAX_LENGTH as lightImageNameMaxLength,
} from '@daoyuan/content/images/limits';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodPackageType,
  workshopDymodVersionSchemaV1,
} from './identity-contracts';

const stableNumericTriple = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

function acceptedByPreviousVersionSchema(value: string): boolean {
  return stableNumericTriple.test(value) && semver.valid(value) === value;
}

describe('Workshop Dymod light identity contracts', () => {
  it('preserves the previous canonical stable SemVer acceptance boundary', () => {
    const components = [
      '0',
      '1',
      '10',
      String(Number.MAX_SAFE_INTEGER),
      String(Number.MAX_SAFE_INTEGER + 1),
      '01',
      '99999999999999999999999999999999999999999999999999999999',
    ];
    const candidates = [
      ...components.flatMap((major) => components.flatMap((minor) => (
        components.map((patch) => `${major}.${minor}.${patch}`)
      ))),
      '1.2.3-alpha.1',
      '1.2.3+build',
      'v1.2.3',
      ' 1.2.3',
      '1.2.3 ',
      '1.2.3\n',
      '1.2',
      '1.2.3.4',
      '-1.2.3',
    ];

    for (const candidate of candidates) {
      expect(
        workshopDymodVersionSchemaV1.safeParse(candidate).success,
        candidate,
      ).toBe(acceptedByPreviousVersionSchema(candidate));
    }
  });

  it('keeps the exact package and entry identity grammar', () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const valid = [
      'dlc:daoyuan.snow',
      'dlc:daoyuan.snow_land2',
      `mod:${publisherId}.snow`,
      `mod:${publisherId}.snow_land2`,
    ];
    const invalid = [
      'dlc:daoyuan.Snow',
      'dlc:daoyuan.2snow',
      `mod:${publisherId}.Snow`,
      `mod:pub_v01_${'a'.repeat(32)}.snow`,
      `mod:pub_v1_${'A'.repeat(32)}.snow`,
    ];

    for (const value of valid) {
      expect(workshopDymodPackageIdSchemaV1.safeParse(value).success).toBe(true);
    }
    for (const value of invalid) {
      expect(workshopDymodPackageIdSchemaV1.safeParse(value).success).toBe(false);
    }

    expect(workshopDymodEntryIdSchemaV1.safeParse(
      'entry_01890d57-02d8-7cc1-98a1-123456789abc',
    ).success).toBe(true);
    expect(workshopDymodEntryIdSchemaV1.safeParse(
      'entry_01890d57-02d8-4cc1-98a1-123456789abc',
    ).success).toBe(false);
  });

  it('derives a package type from the owned ID grammar and rejects IDs outside it', () => {
    expect(workshopDymodPackageType('dlc:daoyuan.snow')).toBe('dlc');
    expect(workshopDymodPackageType(`mod:pub_v1_${'a'.repeat(32)}.snow`)).toBe('mod');
    for (const value of ['mod:pub_v1_example.snow', 'dlc:other.snow', 'xyz', '']) {
      expect(workshopDymodPackageType(value), value).toBeNull();
    }
  });

  it('keeps the normalized bounded entity display-name contract', () => {
    expect(publicImageNameMaxLength).toBe(lightImageNameMaxLength);
    expect(workshopDymodEntityDisplayNameSchemaV1.safeParse(
      '名'.repeat(lightImageNameMaxLength),
    ).success).toBe(true);

    for (const value of [
      '名'.repeat(lightImageNameMaxLength + 1),
      ' 雪女',
      '雪女 ',
      'e\u0301',
      '雪\r女',
      '\ud800',
    ]) {
      expect(workshopDymodEntityDisplayNameSchemaV1.safeParse(value).success).toBe(false);
    }
  });
});
