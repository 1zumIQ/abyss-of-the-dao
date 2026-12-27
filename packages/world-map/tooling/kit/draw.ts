/**
 * Draws an outline as a painter is to see it, as large as it says itself.
 *
 *     pnpm exec tsx kit/draw.ts kun/body/guides/fins.svg > fins.png
 */
import { readFileSync } from 'node:fs';
import { onPage } from './browser';

const outline = readFileSync(process.argv[2], 'utf8');
await onPage('tooling/kit/page.html', async (page) => {
  await page.setContent(outline);
  process.stdout.write(await page.locator('svg').screenshot({ omitBackground: true }));
});
