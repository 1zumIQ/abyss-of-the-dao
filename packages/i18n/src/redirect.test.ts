import { describe, expect, it, vi } from 'vitest';

import { redirectInLocale } from '@daoyuan/i18n/redirect';

vi.mock('next/navigation', () => ({
  redirect: (location: string) => { throw new Error(location); },
}));

describe('redirectInLocale', () => {
  it.each([
    ['zh', '/v54/lore/a?q=b', '/zh/v54/lore/a?q=b'],
    ['zh', '/workshop/drafts/x/basic', '/workshop/zh/drafts/x/basic'],
    ['en', '/v54/lore/a', '/v54/lore/a'],
  ])('leads a %s page to %s at %s', (locale, href, location) => {
    expect(() => redirectInLocale(locale, href)).toThrow(new Error(location));
  });
});
