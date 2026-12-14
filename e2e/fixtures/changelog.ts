import { expect, type Page } from '@playwright/test';
import { wikiChangelog } from './app-copy';

export async function changelogUpdateLink(page: Page, name: string) {
  // Scroll to v50 after hydration. Jumping there in the initial URL starts
  // loading thumbnails before the timeline can virtualize the lists.
  await page.goto('/changelog', { waitUntil: 'domcontentloaded' });
  // Before hydration the document link cannot open the route modal.
  await expect(page.getByRole('button', {
    name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
  })).toBeEnabled({ timeout: 30_000 });

  // The same character also appears in the virtualized v49 additions.
  const version = page.locator('#version-v50');
  await version.getByRole('heading', { name: wikiChangelog('loreArtworkChanges') }).scrollIntoViewIfNeeded();
  const link = version.getByRole('link', { name, exact: true }).filter({ hasText: name });
  await expect(link).toBeVisible();
  return link;
}
