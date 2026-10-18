import { describe, expect, it } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import {
  getChangelogNavigationItems,
  getPublishedChangelog,
} from './changelog-projection';

describe('changelog server projection', () => {
  it('projects only published changelog entries', () => {
    const changelog = getPublishedChangelog();

    expect(changelog.length).toBeGreaterThan(0);
    expect(changelog.every(({ version }) => (
      PUBLISHED_VERSION_KEYS.includes(version as (typeof PUBLISHED_VERSION_KEYS)[number])
    ))).toBe(true);
  });

  it('provides the version navigation projection without timeline details', () => {
    expect(getChangelogNavigationItems()).toEqual(
      getPublishedChangelog().map(({ version, label }) => ({ version, label })),
    );
  });
});
