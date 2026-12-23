/**
 * Review values for browser layout fixtures, each accepted by the contract that stores it, so suites outside the
 * package can render them and find them again by their text.
 */
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import { packageSummarySchema } from '@daoyuan/domain/mod-content/primitives';

import type { ReviewRelationsSummaryTransportV1 } from '../src/domain/transport';

function dependency(targetId: string, range: string): ReviewRelationsSummaryTransportV1['dependencies'][number] {
  return {
    relation: 'dependency',
    targetId: workshopNormalizedLabelSchema.parse(targetId),
    range: semverRangeSchema.parse(range),
  };
}

/** A dependency whose range fits beside its long target, and one whose 60-letter prerelease tag cannot. */
export const reviewDependencyFixtures = {
  short: dependency('daoyuan.regex.workshop_character_injection', '^5.4.2'),
  long: dependency('daoyuan.core', `>=5.2.0-${'abcdefghij'.repeat(6)} <6.0.0`),
} as const;

/** A 119-character summary written as a link whose last path segment has no break opportunity. */
export const reviewLinkSummary = packageSummarySchema.parse(
  'Install guide: https://workshop.example/guides/CharacterCardSetupWalkthroughForWorldbookEntriesOpeningPresetsAndScripts',
);
