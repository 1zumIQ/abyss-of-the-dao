import semver from 'semver';
import { describe, expect, it } from 'vitest';

import {
  IMAGE_NAME_MAX_LENGTH as lightImageNameMaxLength,
} from '@daoyuan/content/images/limits';
import {
  workshopDymodEntityDisplayNameSchemaV1,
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

  it('keeps the normalized bounded entity display-name contract', () => {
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
