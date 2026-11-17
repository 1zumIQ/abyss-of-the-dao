import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import semver from 'semver';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { ruleFinding, versionLocator } from '../findings';

export const packageIdentitySemverRule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
  ruleId: 'package.identity-semver',
  ruleVersion: '1',
  target: 'version',
  evaluate(snapshot) {
    const version = snapshot.draft.data.version;
    if (!packageVersionSchema.safeParse(version).success) {
      return [ruleFinding(
        'version_invalid',
        'Release version must be a canonical stable SemVer',
        versionLocator(),
      )];
    }
    if (
      snapshot.baseRelease !== null
      && !semver.gt(version, snapshot.baseRelease.version)
    ) {
      return [ruleFinding(
        'version_not_newer',
        `Release version must be higher than base release ${snapshot.baseRelease.version}`,
        versionLocator(),
      )];
    }
    return [];
  },
});
