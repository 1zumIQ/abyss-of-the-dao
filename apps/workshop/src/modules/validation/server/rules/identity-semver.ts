import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import semver from 'semver';

import { packageVersionSchema } from '@/modules/content/domain';
import type {
  ValidationRuleFindingV1,
  ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { ruleFinding, versionLocator } from '../rule-findings';

export const packageIdentitySemverRule = defineRule<ValidationSnapshotDataV2, ValidationRuleFindingV1>({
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
