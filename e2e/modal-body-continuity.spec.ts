import { expect, test, type Page } from '@playwright/test';
import { serveEmptyWeeklyRankings } from './fixtures/weekly-rankings';

const NAME = '林若悠';
const SEARCHED_GALLERY = `/v55?q=${encodeURIComponent(NAME)}`;

/** What each painted frame of the open character Modal showed. */
type ModalFrameSample = Readonly<{ name: string | null; isLoading: boolean; hasBody: boolean; hasMark: boolean }>;

declare global {
  interface Window {
    modalFrames?: ModalFrameSample[];
  }
}

async function sampleModalFrames(page: Page) {
  await page.evaluate(() => {
    const frames: ModalFrameSample[] = [];
    window.modalFrames = frames;
    const sample = () => {
      const dialog = document.querySelector('[role=dialog]');
      if (dialog) {
        const body = dialog.querySelector('.c-character-modal__markdown-section > .c-markdown');
        frames.push({
          name: dialog.getAttribute('aria-label'),
          isLoading: dialog.hasAttribute('aria-busy'),
          hasBody: Boolean(body?.textContent?.trim()),
          hasMark: Boolean(body?.querySelector('mark')),
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

const openCharacter = (page: Page, name: string) => (
  page.getByRole('main').getByRole('link', { name: new RegExp(name, 'u') }).first().click()
);

test('stepping between characters replaces one complete Modal with the next', async ({ page }) => {
  // A ranking outage opens a separate notice dialog before the first character.
  await serveEmptyWeeklyRankings(page);
  await page.goto('/v55?sort=legacy');
  await page.getByRole('main').getByRole('link').filter({ has: page.locator('img') }).first().click();
  const dialog = page.getByRole('dialog').and(page.locator(':not([aria-busy])'));
  await expect(dialog).toBeVisible();
  await sampleModalFrames(page);

  for (let step = 0; step < 3; step += 1) {
    const previous = await dialog.getAttribute('aria-label');
    await page.locator('.c-modal-wrapper__desktop-nav-btn--next:enabled').dispatchEvent('click');
    await expect(dialog).not.toHaveAttribute('aria-label', previous!);
  }

  const frames = await page.evaluate(() => window.modalFrames!);
  expect(new Set(frames.map(({ name }) => name)).size).toBe(4);
  expect(frames.filter(({ isLoading, hasBody }) => isLoading || !hasBody)).toEqual([]);
});

test('a Modal opened from a search shows its marks with its body', async ({ page }) => {
  await page.goto(SEARCHED_GALLERY);
  await expect(page.getByRole('main').getByRole('link', { name: new RegExp(NAME, 'u') }).first()).toBeVisible();
  // The searched gallery loads the renderer that draws the marks.
  await page.waitForLoadState('networkidle');
  await sampleModalFrames(page);
  await openCharacter(page, NAME);
  await expect(page.getByRole('dialog', { name: NAME, exact: true }).locator('mark').first()).toBeAttached();

  const complete = (await page.evaluate(() => window.modalFrames!)).filter(({ isLoading, hasBody }) => !isLoading && hasBody);
  expect(complete.length).toBeGreaterThan(0);
  expect(complete.filter(({ hasMark }) => !hasMark)).toEqual([]);
});

test('a passage selected in a stored body copies as Markdown', async ({ page }) => {
  await page.goto(`/v55/characters/${encodeURIComponent(NAME)}`);
  const copied = await page.evaluate(async () => {
    const strong = document.querySelector('.c-character-modal__markdown-section strong')!;
    window.getSelection()!.selectAllChildren(strong);
    // The parser loads with the selection; a copy before it arrives keeps the browser's plain text.
    for (;;) {
      const data = new DataTransfer();
      strong.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
      const markdown = data.getData('text/markdown');
      if (markdown) return { markdown, text: strong.textContent };
      await new Promise(requestAnimationFrame);
    }
  });
  expect(copied.markdown).toBe(`**${copied.text}**`);
});
