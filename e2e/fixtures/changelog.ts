import { expect, type Page } from '@playwright/test';
import { wikiChangelog } from './app-copy';

export async function changelogUpdateLink(page: Page, name: string) {
  await page.goto('/changelog#version-v50', { waitUntil: 'domcontentloaded' });
  // Before hydration the document link cannot open the route modal.
  await expect(page.getByRole('button', {
    name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
  })).toBeEnabled();

  // The same character also appears in the virtualized v49 additions.
  const version = page.locator('#version-v50');
  await version.getByRole('heading', { name: wikiChangelog('loreArtworkChanges') }).scrollIntoViewIfNeeded();
  const link = version.getByRole('link', { name, exact: true }).filter({ hasText: name });
  await expect(link).toBeVisible();
  return link;
}
