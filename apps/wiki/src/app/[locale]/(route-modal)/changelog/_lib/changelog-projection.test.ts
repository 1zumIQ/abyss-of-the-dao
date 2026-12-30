import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { getPublishedChangelog } from "./changelog-projection";

describe('changelog server projection', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the same asset origin as character details for new, changed and previous portraits', async () => {
    const origin = 'https://assets.example';
    vi.stubEnv('DAOYUAN_ASSET_ORIGIN', origin);
    const changelog = await getPublishedChangelog();
    const origins = new Set<string>();
    for (const { added, updated } of changelog) {
      for (const { portrait } of added) origins.add(new URL(portrait.url).origin);
      for (const { portrait, previousPortrait } of updated) {
        origins.add(new URL(portrait.url).origin);
        if (previousPortrait) origins.add(new URL(previousPortrait.url).origin);
      }
    }
    expect(origins).toEqual(new Set([origin]));
  });

  it('projects only published changelog entries', async () => {
    const changelog = await getPublishedChangelog();

    expect(changelog.length).toBeGreaterThan(0);
    expect(changelog.every(({ version }) => (
      PUBLISHED_VERSION_KEYS.includes(version as (typeof PUBLISHED_VERSION_KEYS)[number])
    ))).toBe(true);
  });

  it('carries only what the timeline shows, without a placeholder for its avatars', async () => {
    const changelog = await getPublishedChangelog();
    const added = changelog.flatMap((item) => item.added);
    const updated = changelog.flatMap((item) => item.updated);
    const keysOf = (items: readonly object[]) => new Set(items.flatMap((item) => Object.keys(item)));

    expect(keysOf(added)).toEqual(new Set(['name', 'gender', 'realm', 'affiliation', 'portrait']));
    expect(keysOf(updated)).toEqual(new Set(['name', 'settings', 'textUpdatedFields', 'portrait', 'previousPortrait']));
    expect(keysOf([...added, ...updated].map(({ portrait }) => portrait))).toEqual(new Set(['url', 'width', 'height']));
    expect(JSON.stringify(changelog)).not.toContain('data:image');
  });

  it('names the artwork each version replaced', async () => {
    vi.stubEnv('DAOYUAN_ASSET_ORIGIN', undefined);
    const [entries, changelog] = await Promise.all([generatedCatalogSource.loadCatalogChangelog(), getPublishedChangelog()]);
    const replaced = entries.flatMap((entry) => entry.updated.flatMap(({ name, image }) => (
      image ? [[entry.version, name, image.oldPortrait.url, image.newPortrait.url]] : []
    )));

    expect(replaced.length).toBeGreaterThan(0);
    // The page compares the replaced artwork with the character's own portrait.
    expect(changelog.flatMap((item) => item.updated.flatMap(({ name, portrait, previousPortrait }) => (
      previousPortrait ? [[item.version, name, previousPortrait.url, portrait.url]] : []
    )))).toEqual(replaced);
  });
});
