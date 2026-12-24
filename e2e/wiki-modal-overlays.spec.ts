import { expect, test, type Locator, type Page } from '@playwright/test';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { messages as popularityMessages } from '@daoyuan/applause/ui/messages';
import { messages as shareMessages } from '@daoyuan/sharing/ui/messages';
import { copy } from './fixtures/copy';
import { termPopoverMarkdown } from './fixtures/term-popover-copy';
import { startWikiModalOverlaysServer } from './fixtures/wiki-modal-overlays-server';
import {
  sharedAliasEntries,
  sharedLoreAlias,
  type AliasCategory,
} from './fixtures/wiki-modal-overlays-terms';
import { uiMessages } from '@daoyuan/ui/messages';

const popularity = copy(popularityMessages);
const shareDialog = copy(shareMessages);

let fixture: Awaited<ReturnType<typeof startWikiModalOverlaysServer>>;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startWikiModalOverlaysServer();
});
test.afterAll(async () => { await fixture?.close(); });

async function openModal(page: Page, parameters: Readonly<Record<string, string>> = {}) {
  const url = new URL(fixture.origin);
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
  await page.goto(url.href);
  const modal = page.getByRole('dialog', { name: '蓬莱仙岛', exact: true });
  await expect(modal).toBeVisible();
  return modal;
}

async function expectFocusInTermCard(page: Page) {
  const focusedInCard = await page.evaluate(() => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const root = active?.getRootNode();
    return root instanceof ShadowRoot && root.host.localName === 'dao-term-popover' && active?.localName === 'button';
  });
  expect(focusedInCard, 'focus stays on a term card control').toBe(true);
}

async function pressUntilFocused(page: Page, key: string, target: Locator) {
  for (let index = 0; index < 6; index += 1) {
    if (await target.evaluate((element) => element === (element.getRootNode() as Document | ShadowRoot).activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

/** Tab from the focused toast region to a control, failing if focus leaves the region. */
async function tabWithinToasts(page: Page, region: Locator, control: Locator) {
  for (let index = 0; index < 4 && !(await control.evaluate((element) => element === document.activeElement)); index += 1) {
    await page.keyboard.press('Tab');
    expect(await region.evaluate((element) => element.contains(document.activeElement)), 'Tab stays in the toast region').toBe(true);
  }
}

// The frame's Tab trap and the card's stacking ignore the viewport, so the
// keyboard and readability cases run at one width. The card does clamp its
// position to the viewport: the phone-width test below checks Open entry's
// hit area there.
const viewports = [
  { label: 'desktop', viewport: { width: 1280, height: 900 } },
];

for (const { label, viewport } of viewports) {
  test(`ambiguous term card is keyboard reachable inside the detail modal on ${label}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const modal = await openModal(page);
    const term = modal.getByRole('link', { name: '东极青木域', exact: true });
    await term.focus();
    await page.keyboard.press('Enter');

    const card = page.getByRole('dialog', { name: '东极青木域', exact: true });
    const open = card.getByRole('button', { name: termPopoverMarkdown('openEntry'), exact: true });
    const character = card.getByRole('button', { name: /苏琉璃/u });
    await expect(term, 'opening the card leaves focus on its term').toBeFocused();
    await page.keyboard.press('Tab');
    await expect(open, 'Tab from the term enters the card').toBeFocused();
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      await expectFocusInTermCard(page);
    }

    await pressUntilFocused(page, 'Tab', character);
    await page.keyboard.press('Enter');
    const selected = page.getByRole('dialog', { name: '苏琉璃', exact: true });
    await expect(selected.getByRole('button', { name: /苏琉璃/u }), 'choosing a candidate keeps its focus').toBeFocused();
    await pressUntilFocused(page, 'Shift+Tab', selected.getByRole('button', { name: termPopoverMarkdown('openEntry'), exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('Opened /v54/characters/%E8%8B%8F%E7%90%89%E7%92%83');
    await expect(selected).toHaveCount(0);

    await term.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await expectFocusInTermCard(page);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(term, 'closing the card returns focus to its term').toBeFocused();
    await expect(modal, 'Escape closes only the card').toBeVisible();

    await term.click();
    await card.getByRole('button', { name: termPopoverMarkdown('openEntry'), exact: true }).click();
    await expect(page.getByRole('status'), 'pointer navigation still works').toHaveText(/^Opened \/v54\//u);
  });
}

type TextBox = { text: string; left: number; right: number; top: number; bottom: number; width: number; clipped: boolean };

/** The box of each matched element, and whether it cuts its content short. */
function textBoxes(locator: Locator): Promise<TextBox[]> {
  return locator.evaluateAll((elements) => elements.map((element) => {
    const { left, right, top, bottom, width } = element.getBoundingClientRect();
    return {
      text: element.textContent ?? '',
      left, right, top, bottom, width,
      clipped: element.scrollWidth > element.clientWidth,
    };
  }));
}

function contains(outer: TextBox, inner: TextBox) {
  return inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
}

function overlaps(a: TextBox, b: TextBox) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const categoryLabel = ({ category }: { category: string }) => termPopoverMarkdown('loreCategory', { category });

/** The probe points on the button's centre and edges that hit something else. */
function coveredEdges(button: Locator) {
  return button.evaluate((element) => {
    const root = element.getRootNode() as Document | ShadowRoot;
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return [[x, y], [left + 2, y], [right - 2, y], [x, top + 2], [x, bottom - 2]]
      .filter(([pointX, pointY]) => root.elementFromPoint(pointX!, pointY!) !== element);
  });
}

/** Opens the candidate card of the alias two Workshop Lore entries share; the first entry leads it. */
async function openAliasCard(page: Page, category: AliasCategory) {
  const entries = sharedAliasEntries(category);
  const modal = await openModal(page, { aliasCategory: category });
  await modal.getByRole('link', { name: sharedLoreAlias, exact: true }).click();
  const card = page.getByRole('dialog', { name: entries[0].title, exact: true });
  await expect(card).toBeVisible();
  return { card, entries, open: card.getByRole('button', { name: termPopoverMarkdown('openEntry'), exact: true }) };
}

for (const { label, viewport } of viewports) {
  for (const category of ['long', 'short'] as const) {
    test(`candidate titles stay readable beside a ${category} category on ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const { card, entries, open } = await openAliasCard(page, category);
      const [cardBox] = await textBoxes(card);
      const titles = (await Promise.all(entries.map(({ title }) => textBoxes(card.getByText(title, { exact: true }))))).flat();
      const categories = (await Promise.all(entries.map((entry) => textBoxes(card.getByText(categoryLabel(entry), { exact: true }))))).flat();
      const pieces = [...titles, ...categories, ...await textBoxes(open)];

      expect(cardBox!.clipped, 'the card does not scroll sideways').toBe(false);
      expect(titles, 'the heading and both candidate rows show a title').toHaveLength(3);
      // A long category may be cut short; a title, or a short category, never is.
      for (const shown of category === 'long' ? titles : [...titles, ...categories]) {
        expect(shown.width > 0 && !shown.clipped, `${shown.text} shows in full`).toBe(true);
      }
      expect(pieces.filter((piece) => !contains(cardBox!, piece)).map(({ text }) => text), 'everything stays inside the card').toEqual([]);
      const collisions = pieces.flatMap((a, index) => pieces.slice(index + 1)
        .filter((b) => overlaps(a, b))
        .map((b) => `${a.text} / ${b.text}`));
      expect(collisions, 'no title, category or action runs into another').toEqual([]);
    });

    // Only a long category can crowd Open entry; the test above keeps it clear of a short one.
    if (category === 'long') test(`Open entry stays directly reachable beside a ${category} category on ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const { entries, open } = await openAliasCard(page, category);
      expect(await coveredEdges(open), 'nothing covers any edge of Open entry').toEqual([]);

      await page.keyboard.press('Tab');
      await expect(open, 'Tab from the term reaches Open entry').toBeFocused();
      await open.click();
      await expect(page.getByRole('status')).toHaveText(`Opened ${entries[0].href}`);
    });
  }
}

test('on a phone, candidate cards keep complete titles in the accessibility tree and Open entry uncovered', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { card, entries, open } = await openAliasCard(page, 'long');
  expect(await coveredEdges(open), 'nothing covers any edge of Open entry').toEqual([]);
  const [primary] = entries;

  await expect(card).toMatchAriaSnapshot(`
    - heading ${JSON.stringify(primary.title)} [level=2]
    - text: ${JSON.stringify(categoryLabel(primary))}
  `);
  for (const entry of entries) {
    await expect(card.getByRole('button', { name: entry.title })).toHaveAccessibleName(`${entry.title} ${categoryLabel(entry)}`);
  }
});

test('Share inside the detail modal owns Escape and keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const modal = await openModal(page);
  const trigger = modal.getByRole('button', { name: shareDialog('share'), exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');

  const share = page.getByRole('dialog', { name: /苏琉璃/u });
  const draft = share.getByRole('textbox');
  await expect(draft, 'opening Share moves focus into it').toBeFocused();
  await page.keyboard.type('来自蓬莱的邀请');
  for (let index = 0; index < 5; index += 1) {
    await page.keyboard.press('Tab');
    expect(await share.evaluate((element) => element.contains(document.activeElement)), 'Tab stays in Share').toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await share.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(share).toHaveCount(0);
  await expect(modal, 'Escape closes only Share').toBeVisible();
  await expect(trigger, 'focus returns to the Share trigger').toBeFocused();

  await trigger.click();
  await expect(draft).toBeFocused();
  await page.mouse.click(8, 8);
  await expect(share, 'a backdrop press closes Share').toHaveCount(0);
  await expect(modal).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('status'), 'Escape without Share closes the detail').toHaveText('Detail closed');
});

test('the share link and close control stay reachable on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  const modal = await openModal(page, { characterName: '苏琉璃'.repeat(66) });
  await modal.getByRole('button', { name: shareDialog('share'), exact: true }).click();
  const share = page.getByRole('dialog', { name: /苏琉璃/u });
  await share.getByRole('button', { name: shareDialog('shareToDiscord'), exact: true }).click();
  const link = share.getByRole('textbox', { name: shareDialog('shareLink'), exact: true });
  await link.click();
  await expect(share).toBeInViewport({ ratio: 1 });
  await expect(link).toBeFocused();
  const close = share.getByRole('button', { name: shareDialog('closeShareDialog'), exact: true });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(share).toBeHidden();
});

test('toast controls stay keyboard reachable inside the detail modal', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const modal = await openModal(page);
  await modal.getByRole('button', { name: uiMessages.en.dismissNotice, exact: true }).click();
  const region = page.getByRole('region', { name: uiMessages.en.notifications, exact: true });
  const undo = region.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.keyboard.press('F6');
  await expect(region).toBeFocused();
  await tabWithinToasts(page, region, undo);
  await expect(undo, 'the modal Tab trap does not pull focus out of the toast').toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Undo restored');
  await expect(modal).toBeVisible();
});

test('popularity rows fit each period name beside its rank badge', async ({ page }) => {
  const { name } = ACTIVE_APPLAUSE_CHARACTERS[0]!;
  const now = new Date();
  const counts = { day: 12, week: 80, month: 320, year: 2400, total: 5600 };
  const none = { day: 0, week: 0, month: 0, year: 0, total: 0 };
  await page.route(/\/api\/v1\/characters\/applause\/rankings(\/weekly)?$/u, (route) => {
    const weekly = route.request().url().endsWith('/weekly');
    const periods = getBeijingPeriods(now);
    return route.fulfill({ json: {
      schemaVersion: 3,
      data: {
        asOf: now.toISOString(),
        timezone: 'Asia/Shanghai',
        periods: weekly ? { week: periods.week } : periods,
        characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => {
          const own = index === 0 ? counts : none;
          return weekly ? { characterId, week: own.week } : { characterId, counts: own };
        }),
      },
    } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${fixture.origin}/?popularity`);
  await page.getByRole('button', { name: popularity('viewCharacterPopularity', { p0: name, p1: '' }) }).click();
  const stats = page.getByRole('dialog', { name: popularity('characterPopularity', { p0: name }) });
  await expect(stats.getByText('5,600', { exact: true })).toBeVisible();

  for (const period of ['today', 'thisWeek', 'thisMonth', 'thisYear', 'allTime'] as const) {
    const label = stats.getByText(popularity(period), { exact: true });
    await expect(label).toBeVisible();
    const overflow = await label.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow, `${period} fits its column instead of running under the rank badge`).toBeLessThanOrEqual(0);
  }
});
