import 'server-only';

import semver from 'semver';

import { packageVersionSchema } from '@/modules/content/domain';

import { defineHashedValidationRule } from '../types';
import { ruleFinding, versionLocator } from './helpers';

export const packageIdentitySemverRule = defineHashedValidationRule({
  ruleId: 'package.identity-semver',
  ruleVersion: '1',
  semanticFingerprint: 'canonical-stable-semver-strictly-above-frozen-base-v1',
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
