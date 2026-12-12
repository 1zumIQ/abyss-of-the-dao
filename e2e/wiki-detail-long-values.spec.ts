import { expect, test, type Locator, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { characterPath } from '@daoyuan/content/character/routes';
import { wikiEntryContentSchema } from '@daoyuan/content/wiki-dataset/entry-content';
import { workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { waitForSettledPage } from './fixtures/settle';
import { wikiCharacterFacts, wikiWorkshop } from './fixtures/wiki-detail-copy';

/** The most entries a generated document cites: `WIKI_SUMMARY_MAX_CITATIONS` in packages/wiki-authoring/src/agent/summary.ts. */
const MAX_CITATIONS = 16;
const facets = { gender: '女', world: '玄天界', realm: '合体初期', realmTier: '合体期', affiliation: '散修' };

/** A run of Latin letters with no break opportunity, `length` code units long. */
function unbroken(seed: string, length: number): string {
  return seed.repeat(Math.ceil(length / seed.length)).slice(0, length);
}

/** A character's text as a writer may give it: it must pass the Wiki's editing limits. */
function writable(title: string, aliases: readonly string[] = []): string {
  wikiEntryContentSchema.parse({ kind: 'character', title, aliases, keywords: [], summary: '', body: '', facets, extras: {} });
  return title;
}

type Citation = Readonly<{ title: string; path: string; version?: string }>;

const workshopCitation = (index: number, title: string): Citation => ({
  title: writable(title),
  path: workshopEntryPath('character', workshopWikiEntryId(`0198c0de-0000-7000-8000-${(index + 16).toString(16).padStart(12, '0')}`)),
});
const builtinCitation = (title: string): Citation => ({ title, version: 'v54', path: characterPath('v54', title) });
/** Ordinary references: builtin characters with their version, and Workshop entries of the same package. */
const ordinaryCitations: readonly Citation[] = Array.from({ length: MAX_CITATIONS }, (_, index) => (
  index % 2 === 0
    ? builtinCitation(['苏琉璃', '洛挽心', '商心慈', '霖仙怡', '叶寒霜', '慕容雪', '云梦瑶', '白素心'][index / 2]!)
    : workshopCitation(index, `青木域散修录·第${index}卷`)
));

/**
 * The long case: an unbroken alias and citation title of lengths the Wiki's
 * limits accept, and as many citations as a document may carry. The short
 * case: ordinary aliases and two citations.
 */
const longAlias = unbroken('LinXianyiOfTheAzureWood', 68);
const longTitle = unbroken('ChronicleOfTheEasternAzureWoodRealm', 126);
const cases = [
  {
    label: 'long',
    title: writable('霖仙怡', [longAlias, '霖仙']),
    aliases: [longAlias, '霖仙'],
    alias: longAlias,
    citations: [...ordinaryCitations.slice(0, MAX_CITATIONS - 1), workshopCitation(MAX_CITATIONS, longTitle)],
  },
  {
    label: 'short',
    title: writable('瑶汐', ['瑶汐宫主', '广寒宫之主']),
    aliases: ['瑶汐宫主', '广寒宫之主'],
    alias: '广寒宫之主',
    citations: ordinaryCitations.slice(0, 2),
  },
] as const;

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/wiki/tooling/testing/browser-fixtures/detail-long-values/', import.meta.url),
    compiledStyles: await compileFixtureStyles(new URL('../apps/wiki/src/app/globals.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

type Case = (typeof cases)[number];

async function openDetail(page: Page, { title, aliases, citations }: Case) {
  await page.addInitScript((value) => {
    (window as Window & { wikiDetailFixture?: unknown }).wikiDetailFixture = value;
  }, { title, aliases, facets, packageTitle: '青木域', citations });
  await page.goto(fixture.origin);
  const modal = page.getByRole('dialog', { name: title, exact: true });
  await expect(modal).toBeVisible();
  // Geometry is read once the Modal's entrance has finished moving it.
  await waitForSettledPage(page);
  return modal;
}

/** Presses a control the way the viewport's person does: a tap on a phone, a click on a desktop. */
async function press(target: Locator, touch: boolean, position?: { x: number; y: number }) {
  if (touch) await target.tap({ position });
  else await target.click({ position });
}

async function openSource(page: Page, modal: Locator, touch: boolean) {
  await press(modal.getByRole('button', { name: wikiWorkshop('entryInfo'), exact: true }), touch);
  const card = page.getByRole('dialog', { name: wikiWorkshop('entryInfo'), exact: true });
  await expect(card).toBeVisible();
  await waitForSettledPage(page);
  return card;
}

/**
 * Whether every one of `children` lies inside `container`'s border box: across
 * its width, and down its height too unless the container scrolls them.
 */
async function contains(container: Locator, children: Locator, axes: 'inline' | 'both'): Promise<boolean> {
  // One read of every box, so nothing moves between the container's and its children's.
  return container.evaluate((element, [inner, inlineOnly]) => {
    const outer = element.getBoundingClientRect();
    return inner.length > 0 && inner.every((child) => {
      const box = (child as Element).getBoundingClientRect();
      return box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5
        && (inlineOnly || (box.top >= outer.top - 0.5 && box.bottom <= outer.bottom + 0.5));
    });
  }, [await children.elementHandles(), axes === 'inline'] as const);
}

const overflowsInline = (target: Locator) => target.evaluate((element) => element.scrollWidth > element.clientWidth);

/** Whether `target`'s border box lies inside the viewport, to the rounding of a pixel. */
const withinViewport = (target: Locator) => target.evaluate((element) => {
  const box = element.getBoundingClientRect();
  return box.top >= -0.5 && box.left >= -0.5 && box.bottom <= window.innerHeight + 0.5 && box.right <= window.innerWidth + 0.5;
});

/** Shown whole, but for sub-pixel rounding at the edge of the card's scrolled box. */
const WHOLE = { ratio: 0.99 };

const followed = (page: Page) => page.getByRole('status', { name: 'Followed link', exact: true });

/**
 * The source card is checked in the short viewports its issue names; the
 * facts grid at the full height of a phone, where the Modal is as wide as the
 * screen, and of a desktop.
 */
for (const { label, short, tall, touch } of [
  { label: 'phone', short: { width: 390, height: 600 }, tall: { width: 390, height: 844 }, touch: true },
  { label: 'desktop', short: { width: 740, height: 600 }, tall: { width: 1280, height: 800 }, touch: false },
]) {
  test.describe(`on a ${label}`, () => {
    test.use(touch ? { viewport: short } : { viewport: short, isMobile: false, hasTouch: false });

    for (const data of cases) {
      const last = data.citations.at(-1)!;

      test(`the source card holds ${data.label} citations within itself and the viewport`, async ({ page }) => {
        const card = await openSource(page, await openDetail(page, data), touch);

        expect(await withinViewport(card), 'the card fits the viewport').toBe(true);
        expect(await overflowsInline(card), 'no citation widens the card').toBe(false);
        expect(await contains(card, card.getByRole('link'), 'inline'), 'every link stays across the card').toBe(true);
        for (const citation of data.citations) {
          await expect(card.getByRole('link', { name: citation.title }), 'a citation keeps its name and destination')
            .toHaveAttribute('href', citation.path);
        }
      });

      test(`a pointer reaches the last of ${data.label} citations by scrolling the source card`, async ({ page }) => {
        const card = await openSource(page, await openDetail(page, data), touch);
        const link = card.getByRole('link', { name: last.title });
        const box = (await card.boundingBox())!;

        if (touch) {
          // A finger dragged up the card: Linux headless Chromium ignores a
          // synthesized touch scroll gesture, but scrolls for touch events.
          const session = await page.context().newCDPSession(page);
          const x = box.x + box.width / 2;
          const from = box.y + box.height * 0.9;
          const to = box.y + box.height * 0.1;
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
          for (let step = 1; step <= 20; step += 1) {
            await session.send('Input.dispatchTouchEvent', {
              type: 'touchMove', touchPoints: [{ x, y: from + ((to - from) * step) / 20 }],
            });
          }
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await session.detach();
        } else {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.wheel(0, box.height * 3);
        }

        await expect(link).toBeInViewport(WHOLE);
        await press(link, touch);
        await expect(followed(page)).toHaveText(`Opened ${last.path}`);
      });

      test(`the keyboard reaches the last of ${data.label} citations inside the source card`, async ({ page }) => {
        const modal = await openDetail(page, data);
        await modal.getByRole('button', { name: wikiWorkshop('entryInfo'), exact: true }).focus();
        await page.keyboard.press('Enter');
        const card = page.getByRole('dialog', { name: wikiWorkshop('entryInfo'), exact: true });
        const link = card.getByRole('link', { name: last.title });
        await expect(card).toBeVisible();

        for (let step = 0; step <= data.citations.length + 2; step += 1) {
          if (await link.evaluate((element) => element === document.activeElement)) break;
          await page.keyboard.press('Tab');
          expect(await card.evaluate((element) => element.contains(document.activeElement)), 'Tab stays in the source card').toBe(true);
        }

        await expect(link).toBeFocused();
        await expect(link).toBeInViewport(WHOLE);
        await page.keyboard.press('Enter');
        await expect(followed(page)).toHaveText(`Opened ${last.path}`);
      });

      test(`a ${data.label} alias copy token stays within the facts and copies the whole alias`, async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: fixture.origin });
        await page.setViewportSize(tall);
        const modal = await openDetail(page, data);
        const { alias } = data;
        const name = wikiCharacterFacts('copyAlias', { p0: alias });
        const token = modal.getByRole('button', { name, exact: true });
        const aliases = modal.getByRole('definition').filter({ has: page.getByRole('button', { name, exact: true }) });

        expect(await contains(aliases, token, 'both'), 'the token lies inside the aliases').toBe(true);
        expect(await overflowsInline(aliases), 'no alias widens the facts').toBe(false);
        expect(await overflowsInline(token), 'the token shows its whole alias').toBe(false);
        // The token's far end takes the press, so no part of it is cut off by the panel.
        const box = (await token.boundingBox())!;
        await press(token, touch, { x: box.width - 2, y: box.height / 2 });
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(alias);
      });
    }
  });
}
