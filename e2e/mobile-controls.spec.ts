import { PUBLISHED_VERSION_KEYS, VERSION_LABELS } from '@daoyuan/content/versioning';
import { uiMessages } from '@daoyuan/ui/messages';
import { expect, test } from '@playwright/test';
import { startMobileControlsFixture } from './fixtures/mobile-controls-server';
import { versionSelect } from '@daoyuan/wiki/testing/messages';
import { wikiGalleryState, wikiModal, wikiVersionSelect } from './fixtures/app-copy';
import { copy } from './fixtures/copy';

let fixture: Awaited<ReturnType<typeof startMobileControlsFixture>>;
test.beforeAll(async () => { fixture = await startMobileControlsFixture(); });
test.afterAll(async () => { await fixture.close(); });

const longCharacterName = 'ACharacterNameWithoutAnySpaces'.repeat(3);
const [oldestVersion, nextOldestVersion] = PUBLISHED_VERSION_KEYS;
const oldestVersionLabel = VERSION_LABELS[oldestVersion];
const newestVersionLabel = VERSION_LABELS[PUBLISHED_VERSION_KEYS.at(-1)!];

test('character cards preserve names before affiliations without overflowing long names', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.wikiOrigin}/?character-cards&locale=zh`);
  const cards = page.getByRole('region', { name: 'Character cards' });
  const heading = cards.getByRole('heading', { name: '洛挽心', exact: true });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  const affiliation = cards.getByTitle('南梁古国第一青楼醉仙楼及斩仙盟').first();
  expect(await affiliation.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(1);
  const shortAffiliation = cards.getByTitle('散修');
  await expect(shortAffiliation).toBeVisible();
  expect(await shortAffiliation.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);

  const longNameCard = cards.getByRole('article').filter({ has: page.getByRole('heading', { name: longCharacterName, exact: true }) });
  const longName = longNameCard.getByRole('heading');
  expect(await longName.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(1);
  const frame = (await longNameCard.boundingBox())!;
  const nameBounds = (await longName.boundingBox())!;
  const genderBounds = (await longNameCard.getByLabel('性别：女', { exact: true }).boundingBox())!;
  expect(nameBounds.x + nameBounds.width).toBeLessThanOrEqual(genderBounds.x);
  expect(genderBounds.x + genderBounds.width).toBeLessThanOrEqual(frame.x + frame.width);
  expect(frame.x + frame.width).toBeLessThanOrEqual(360);
});

for (const [width, name, textSize] of [
  [320, longCharacterName, '100%'],
  [390, '卡斯蒂利亚·哈布斯堡', '125%'],
  [1280, longCharacterName, '100%'],
] as const) {
  test(`long character titles keep the modal profile inside its frame at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.wikiOrigin}/?character-modal&locale=zh&name=${encodeURIComponent(name)}`);
    await page.addStyleTag({ content: `html { font-size: ${textSize}; }` });
    const dialog = page.getByRole('dialog', { name, exact: true });
    const heading = dialog.getByRole('heading', { name, exact: true });
    const fields = dialog.getByRole('definition');
    await expect(fields.first()).toBeVisible();
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    expect(await fields.evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
    const frame = (await dialog.boundingBox())!;
    const content = [heading, ...await fields.all()];
    if (width < 640) content.push(dialog.getByRole('button', { name: 'More character actions' }));
    for (const element of content) {
      const bounds = (await element.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(frame.x);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(frame.x + frame.width);
    }
  });
}

for (const app of ['workshop', 'wiki']) {
  test(`${app} mobile navigation and menu controls share the 40px size`, async ({ page }) => {
    await page.goto(app === 'wiki' ? fixture.wikiOrigin : fixture.origin);
    const search = page.getByRole('button', { name: 'Search', exact: true });
    const trigger = page.getByRole('button', { name: uiMessages.en.openSettings, exact: true });
    for (const action of [search, trigger]) {
      await expect(action).toBeVisible();
      expect(await action.boundingBox()).toMatchObject({ width: 40, height: 40 });
    }
    expect(await page.getByRole('group', { name: 'Text view' }).boundingBox()).toMatchObject({ height: 40 });

    await trigger.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect.poll(() => menu.evaluate((node) => node.getAnimations().length)).toBe(0);

    // A single-choice toggle group is a radiogroup of radio items.
    const sort = menu.getByRole('radiogroup', { name: app === 'wiki' ? 'Sort order' : 'Sort' });
    expect(await sort.boundingBox()).toMatchObject({ height: 40 });
    if (app === 'workshop') {
      expect(await menu.getByRole('radiogroup', { name: 'Directory scope', exact: true }).boundingBox()).toMatchObject({ height: 40 });
    } else {
      const toggles = menu.getByRole('group', { name: 'Quick options' }).getByRole('button');
      await expect(toggles).toHaveCount(3);
      for (const toggle of await toggles.all()) {
        expect(await toggle.boundingBox()).toMatchObject({ height: 40 });
      }
    }
    for (const name of ['Filters', 'Reset filters', 'Notifications', 'Settings']) {
      expect(await menu.getByRole('menuitem', { name, exact: true }).boundingBox()).toMatchObject({ height: 40 });
    }
    expect(await menu.getByRole('menuitemcheckbox', { name: 'Light mode' }).boundingBox()).toMatchObject({ height: 40 });

    await page.keyboard.press('Escape');
    await search.click();
    const input = page.getByRole('searchbox', { name: 'Search', exact: true });
    await input.fill('test');
    for (const action of [page.getByRole('button', { name: uiMessages.en.clearSearch }), page.getByRole('button', { name: uiMessages.en.cancel, exact: true })]) {
      expect(await action.boundingBox()).toMatchObject({ height: 40 });
    }
  });
}

test('desktop topbar folds older releases and preserves the current version', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${fixture.wikiOrigin}/?topbar`);
  const trigger = page.getByRole('banner').getByRole('button', { name: wikiGalleryState('version'), exact: true });
  await trigger.click();
  const menu = page.getByRole('menu', { name: wikiGalleryState('version'), exact: true });
  await expect(menu.getByRole('menuitemradio')).toHaveCount(3);
  await expect(menu.getByRole('menuitemradio', { name: newestVersionLabel, exact: true })).toBeChecked();
  const oldestOption = menu.getByRole('menuitemradio', { name: oldestVersionLabel, exact: true });
  await expect(oldestOption).toHaveCount(0);
  const history = menu.getByRole('menuitem', { name: wikiVersionSelect('history') });
  await expect(history).toHaveAttribute('aria-expanded', 'false');
  await history.click();
  await expect(history).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitemradio')).toHaveCount(PUBLISHED_VERSION_KEYS.length);
  await oldestOption.click();
  await expect(menu).not.toBeVisible();
  await expect(trigger).toHaveText(oldestVersionLabel);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(menu.getByRole('menuitemradio')).toHaveCount(4);
  await expect(oldestOption).toBeChecked();
  await expect(menu.getByRole('menuitem', { name: wikiVersionSelect('history') })).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('detail version history supports keyboard selection and unavailable versions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(fixture.wikiOrigin);
  const trigger = page.getByRole('button', { name: wikiModal('detailVersion') });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: wikiModal('detailVersion') });
  await expect(menu.getByRole('menuitemradio', { name: newestVersionLabel, exact: true })).toBeDisabled();
  await page.keyboard.press('End');
  const history = menu.getByRole('menuitem', { name: wikiVersionSelect('history') });
  await expect(history).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(history).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('menuitemradio', { name: VERSION_LABELS[nextOldestVersion], exact: true })).toBeDisabled();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio', { name: oldestVersionLabel, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).not.toBeVisible();
  await expect(trigger).toHaveText(oldestVersionLabel);
  await expect(trigger).toBeFocused();
});

test('mobile version group matches menu rows and folds history without closing the menu', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.wikiOrigin}/?locale=zh`);
  await page.addStyleTag({ content: 'html { font-size: 20px; }' });
  await page.getByRole('button', { name: uiMessages.zh.openSettings, exact: true }).click();
  const version = page.getByRole('menuitem', { name: /版本/ });
  const settings = page.getByRole('menuitem', { name: '设置', exact: true });
  const rowGeometry = async (row: typeof version, label: string) => {
    const icon = (await row.locator('svg').first().boundingBox())!;
    const textHeight = await row.getByText(label, { exact: true }).evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().height;
    });
    return { iconWidth: icon.width, iconHeight: icon.height, textHeight };
  };
  const reference = await rowGeometry(settings, '设置');
  expect(await rowGeometry(version, '版本')).toEqual({
    iconWidth: expect.closeTo(reference.iconWidth, 1),
    iconHeight: expect.closeTo(reference.iconHeight, 1),
    textHeight: expect.closeTo(reference.textHeight, 1),
  });

  await version.click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(3);
  const history = page.getByRole('menuitem', { name: copy(versionSelect, 'zh')('history') });
  const oldestOption = page.getByRole('menuitemradio', { name: oldestVersionLabel, exact: true });
  await expect(history).toHaveAttribute('aria-expanded', 'false');
  await history.click();
  await expect(oldestOption).toBeVisible();
  await history.click();
  await expect(oldestOption).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: '设置', exact: true })).toBeVisible();
  await history.click();
  await oldestOption.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '版本', exact: true })).toHaveText(oldestVersionLabel);
});
