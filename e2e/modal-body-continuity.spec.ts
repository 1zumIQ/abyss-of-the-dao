import { expect, test, type Page } from '@playwright/test';

const NAME = '林若悠';
const SEARCHED_GALLERY = `/v55?q=${encodeURIComponent(NAME)}`;

/** A toast is a dialog too, but not a modal one. */
const MODAL = '[role=dialog][aria-modal=true]';

/** What each painted frame showed of the character Modal; a frame without one has no name and no body. */
type ModalFrameSample = Readonly<{ name: string | null; isLoading: boolean; hasBody: boolean; hasMark: boolean }>;

declare global {
  interface Window {
    modalFrames?: ModalFrameSample[];
    copies?: string[];
  }
}

async function sampleModalFrames(page: Page) {
  await page.evaluate((modal) => {
    const frames: ModalFrameSample[] = [];
    window.modalFrames = frames;
    const sample = () => {
      const dialog = document.querySelector(modal);
      const body = dialog?.querySelector('.c-character-modal__markdown-section > .c-markdown');
      frames.push({
        name: dialog?.getAttribute('aria-label') ?? null,
        isLoading: dialog?.hasAttribute('aria-busy') ?? false,
        hasBody: Boolean(body?.textContent?.trim()),
        hasMark: Boolean(body?.querySelector('mark')),
      });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, MODAL);
}

const openCharacter = (page: Page, name: string) => (
  page.getByRole('main').getByRole('link', { name: new RegExp(name, 'u') }).first().click()
);

test('stepping between characters replaces one complete Modal with the next', async ({ page }) => {
  await page.goto('/v55?sort=legacy');
  await page.getByRole('main').getByRole('link').filter({ has: page.locator('img') }).first().click();
  const dialog = page.locator(`${MODAL}:not([aria-busy])`);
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

test('the first copy from a stored body is Markdown, without the parser', async ({ page }) => {
  // A parser that is asked for never arrives.
  await page.route('**/body/renderer*', () => undefined);
  await page.goto(`/v55/characters/${encodeURIComponent(NAME)}`);
  // Until the page hydrates, a copy is the browser's own.
  await expect(page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true })).toBeEnabled();
  const strong = page.locator('.c-character-modal__markdown-section strong').first();
  await strong.evaluate((element) => {
    window.getSelection()!.selectAllChildren(element);
    document.addEventListener('copy', (event) => {
      (window.copies ??= []).push(event.clipboardData!.getData('text/plain'));
    });
  });
  await page.keyboard.press('ControlOrMeta+c');
  expect(await page.evaluate(() => window.copies)).toEqual([`**${await strong.textContent()}**`]);
});
