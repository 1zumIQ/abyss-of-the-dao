import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  privateWorkshopPageLoader,
  requireWorkshopZone,
} from './private-page-loader';

const originalZoneSetting = process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED;

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

function restoreZoneSetting(): void {
  if (originalZoneSetting === undefined) {
    delete process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED;
    return;
  }
  process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED = originalZoneSetting;
}

afterEach(restoreZoneSetting);

describe('private Workshop page loader', () => {
  it.each([undefined, 'false', 'TRUE', '1']) (
    'fails closed for the non-exact zone setting %s before invoking dependencies',
    async (setting) => {
      if (setting === undefined) {
        delete process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED;
      } else {
        process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED = setting;
      }
      const dependency = jest.fn(async () => 'unreachable');
      const load = privateWorkshopPageLoader(dependency);

      await expect(load()).rejects.toMatchObject({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      });
      expect(dependency).not.toHaveBeenCalled();
    },
  );

  it('runs the loader with its original arguments only for exact true', async () => {
    process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED = 'true';
    const dependency = jest.fn(async (draftId: string, offset: number) => (
      `${draftId}:${offset}`
    ));
    const load = privateWorkshopPageLoader(dependency);

    await expect(load('draft-id', 20)).resolves.toBe('draft-id:20');
    expect(dependency).toHaveBeenCalledTimes(1);
    expect(dependency).toHaveBeenCalledWith('draft-id', 20);
  });

  it('supports an explicit environment for deterministic gate checks', () => {
    expect(() => requireWorkshopZone({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' }))
      .not.toThrow();
    expect(() => requireWorkshopZone({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }))
      .toThrow(expect.objectContaining({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      }));
  });

  it('protects every private authoring, review, and administration leaf loader', () => {
    const authoring = source('./authoring-page.ts');
    const review = source('../review/_lib/page-data.ts');
    const administration = source('../admin/_lib/page-data.ts');

    const authoringLoaders = authoring.match(/^export const load\w+ = .+$/gm) ?? [];
    const reviewLoaders = review.match(/^export const read\w+ = .+$/gm) ?? [];
    const administrationLoaders = administration.match(
      /^export const read\w+ = .+$/gm,
    ) ?? [];

    expect(authoringLoaders).not.toHaveLength(0);
    expect(reviewLoaders).not.toHaveLength(0);
    expect(administrationLoaders).not.toHaveLength(0);
    expect(authoringLoaders.every((line) => (
      line.includes('privateWorkshopPageLoader(cache(')
    ))).toBe(true);
    expect(reviewLoaders.every((line) => (
      line.includes('privateWorkshopPageLoader(')
    ))).toBe(true);
    expect(administrationLoaders.every((line) => (
      line.includes('privateWorkshopPageLoader(')
    ))).toBe(true);
  });
});
