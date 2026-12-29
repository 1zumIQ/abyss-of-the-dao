import { renderMetadataToHtml, resolveModuleMetadata } from 'vinext/shims/metadata';
import { expect, it } from 'vitest';

import { createWorkshopRootMetadata } from '@/app/workshop/_lib/workshop-metadata';

import * as accessGate from './(access-gate)/layout';
import * as embed from './(embed)/layout';
import * as localPreview from './(site)/(consumer)/configurations/page';
import * as directory from './(site)/(consumer)/(registry)/page';
import * as privatePages from './(site)/(private)/layout';

/** The robots directive of a page in Production, whose root metadata admits crawlers. */
async function robotsOf(route: Parameters<typeof resolveModuleMetadata>[0], locale: string) {
  const root = createWorkshopRootMetadata({ publicSiteOrigin: 'https://daoyuan.example', runtimeEnvironment: 'production' });
  const html = renderMetadataToHtml({
    ...(await resolveModuleMetadata({ metadata: root })),
    ...(await resolveModuleMetadata(route, { locale })),
  });
  return /<meta name="robots" content="([^"]*)"/u.exec(html)?.[1];
}

it.each([
  { pages: 'the public directory', route: directory, robots: 'index, follow' },
  { pages: 'private pages and their sign-in shells', route: privatePages, robots: 'noindex, nofollow, noarchive' },
  { pages: 'the access gate', route: accessGate, robots: 'noindex, nofollow, noarchive' },
  { pages: 'embedded pages', route: embed, robots: 'noindex, nofollow, noarchive' },
  { pages: 'the local preview', route: localPreview, robots: 'noindex, nofollow, noarchive' },
])('serves $pages as "$robots" in both languages', async ({ route, robots }) => {
  expect(await robotsOf(route, 'en')).toBe(robots);
  expect(await robotsOf(route, 'zh')).toBe(robots);
});
