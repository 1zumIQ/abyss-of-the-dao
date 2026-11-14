import type { publicPathname } from '@daoyuan/i18n/routing';
import { describe, expect, it } from 'vitest';

import { ZONE_PATHS, zoneOfPathname } from './index';

describe('zone URL space', () => {
  it.each([
    ['/workshop', 'workshop'],
    ['/workshop/', 'workshop'],
    ['/workshop/packages/dlc%3Adaoyuan.template_character', 'workshop'],
    ['/workshop-static', 'workshop'],
    ['/workshop-static/registry/v1/current.json', 'workshop'],
    ['/scripts', 'scripts'],
    ['/scripts/widget', 'scripts'],
    ['/scripts-static', 'scripts'],
    ['/scripts-static/chunk.js', 'scripts'],
  ] as const)('gives %s to the %s zone', (pathname, zone) => {
    expect(zoneOfPathname(pathname)).toBe(zone);
  });

  it.each([
    '/',
    '/v54/characters/Lin',
    '/characters/workshop',
    '/api/v1/workshop-search/index',
    '/scripts.js',
  ])('leaves %s to the Wiki', (pathname) => {
    expect(zoneOfPathname(pathname)).toBeNull();
  });

  it('localizes Workshop pages under its base path', () => {
    // i18n cannot import Content, which depends on it: this keeps its basePath
    // parameter in step with the Workshop zone.
    const basePath: Parameters<typeof publicPathname>[1] = ZONE_PATHS.workshop.basePath;
    expect(basePath).toBe('/workshop');
  });
});
