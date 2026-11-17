import { describe, expect, it } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { getPublishedChangelog } from "./changelog-projection";

describe('changelog server projection', () => {
  it('projects only published changelog entries', async () => {
    const changelog = await getPublishedChangelog();

    expect(changelog.length).toBeGreaterThan(0);
    expect(changelog.every(({ version }) => (
      PUBLISHED_VERSION_KEYS.includes(version as (typeof PUBLISHED_VERSION_KEYS)[number])
    ))).toBe(true);
  });
});
