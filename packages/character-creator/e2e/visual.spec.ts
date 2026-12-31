import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { expectContained, expectContainedHorizontally, expectDisjoint, expectNoOverflow, expectNoPageOverflow, settleAnimations } from '@daoyuan/config/testing/browser-geometry';
import { getOpeningBuiltinData } from '@daoyuan/card-data/opening';
import { DEFAULT_OPENING_CORE_VERSION } from '@daoyuan/content/versioning/cards';
import { workshopDymodVersionSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { OPENING_LINE_MAX_LENGTH, OPENING_NAME_MAX_LENGTH } from '@daoyuan/domain/opening/contracts';
import { HostOperationEndedError } from '@daoyuan/tavern-runtime/host-operations';
import type { mountCharacterCreator } from '../src/main';
import { ccText, creatorLocale, type CreatorMessageKey } from '../src/i18n';

// The compiled debug document mounts the production Vue SFC with explicit
// read-only demonstration data. Actual Tavern writes have a separate suite.
type Observations = { errors: string[]; requests: Array<{ method: string; url: string; type: string }> };

test.beforeAll(() => {
  creatorLocale.value = 'zh';
  const input = process.env.OPENING_CREATOR_VISUAL_URL;
  if (!input) throw new Error('Set OPENING_CREATOR_VISUAL_URL to the compiled local creator/debug.html.');
  const url = new URL(input);
  if (!['http:', 'https:'].includes(url.protocol)
    || !['localhost', '127.0.0.1'].includes(url.hostname)
    || url.username || url.password || !url.pathname.endsWith('/debug.html')) {
    throw new Error('Opening creator visual checks require localhost/127.0.0.1 and the read-only debug.html document.');
  }
});

async function openDemo(page: Page): Promise<Observations> {
  const observations: Observations = { errors: [], requests: [] };
  page.on('pageerror', (error) => observations.errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') observations.errors.push(message.text());
  });
  page.on('request', (request) => observations.requests.push({ method: request.method(), url: request.url(), type: request.resourceType() }));
  await page.goto('');
  await expect(page).toHaveTitle(/Reshape Your Fate.*Local demo/u);
  await chooseChinese(page);
  await expect(page.getByRole('heading', { name: '人物与模式', exact: true })).toBeVisible();
  const name = page.getByRole('textbox', { name: '姓名', exact: true });
  await expect(name).toBeEditable();
  await expect(name).toHaveJSProperty('required', true);
  return observations;
}

/** The interface language lives in the top bar's More options menu. */
async function chooseChinese(scope: Pick<Page, 'getByRole'>) {
  await scope.getByRole('button', { name: 'More options', exact: true }).click();
  await scope.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh');
  // The menu relabels itself in Chinese; Escape closes it.
  await scope.getByRole('combobox', { name: '语言', exact: true }).press('Escape');
}

async function assertNoHorizontalOverflow(page: Page, step: string) {
  const dimensions = await page.evaluate(() => ({
    viewport: window.innerWidth,
    width: document.documentElement.clientWidth,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(dimensions.viewport, `${step}: actual CSS viewport`).toBe(page.viewportSize()!.width);
  expect(dimensions.scrollWidth - dimensions.width, `${step}: page horizontally overflows (${JSON.stringify(dimensions)})`).toBeLessThanOrEqual(1);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  const fullPage = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path: fullPage, fullPage: true, animations: 'disabled' });
  await testInfo.attach(name, { path: fullPage, contentType: 'image/png' });
  console.log(`Opening visual screenshot: ${fullPage}`);
  if (['mobile-390', 'desktop-1440'].includes(testInfo.project.name)) {
    const viewport = testInfo.outputPath(`${name}-viewport.png`);
    await page.screenshot({ path: viewport, fullPage: false, animations: 'disabled' });
    await testInfo.attach(`${name}-viewport`, { path: viewport, contentType: 'image/png' });
    console.log(`Opening visual viewport: ${viewport}`);
  }
}

async function goToStep(page: Page, name: string) {
  await page.getByRole('navigation', { name: '开局创建步骤' }).getByRole('button', { name: new RegExp(name, 'u') }).click();
  const heading = page.getByRole('heading', { name, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(page.getByRole('navigation', { name: '开局创建步骤' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /下一步|开始游戏/u })).toBeInViewport({ ratio: 1 });
  await assertNoHorizontalOverflow(page, name);
}

async function assertReadOnly(page: Page, observations: Observations) {
  await goToStep(page, '情景与开场');
  await expect(page.getByRole('button', { name: /开始游戏/u })).toBeDisabled();
  expect(observations.errors, 'compiled creator console/page errors').toEqual([]);
  expect(observations.requests.filter((request) => !['GET', 'HEAD'].includes(request.method)), 'read-only demonstration must not issue writes').toEqual([]);
  expect(observations.requests.filter((request) => ['fetch', 'xhr'].includes(request.type)), 'local selections and searches must not request directory data').toEqual([]);
}

test('main form keeps step edits and selects only the current atomic field', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  await assertNoHorizontalOverflow(page, 'initial profile');
  await capture(page, testInfo, 'main');

  const profile = page.getByRole('main').filter({ has: page.getByRole('heading', { name: '人物与模式', exact: true }) });
  await profile.getByRole('textbox', { name: /^姓名/u }).fill('青禾');
  await profile.getByLabel('身份', { exact: true }).fill('山门前的游方散修');
  const preserved = await Promise.all(['性别', '境界', '灵根', '容貌描述'].map(async (label) => ({
    label, value: await profile.getByLabel(label, { exact: true }).inputValue(),
  })));
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  const raceTrigger = page.getByRole('button', { name: '选择种族预设', exact: true });
  await raceTrigger.click();
  const presetHeading = page.getByRole('heading', { name: '种族预设', level: 1 });
  const back = page.getByRole('button', { name: '返回编辑', exact: true });
  await expect(presetHeading).toBeFocused();
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('main', { name: '种族预设', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '重塑仙缘，返回人物与模式' })).not.toBeVisible();
  const titleBounds = await presetHeading.boundingBox();
  const backBounds = await back.boundingBox();
  const mainBounds = await page.getByRole('main', { name: '种族预设', exact: true }).boundingBox();
  if (!titleBounds || !backBounds || !mainBounds) throw new Error('Preset navigation is not visible');
  expect(backBounds.x + backBounds.width).toBeLessThanOrEqual(titleBounds.x);
  expect(titleBounds.y + titleBounds.height).toBeLessThanOrEqual(mainBounds.y);
  await expect(page.getByRole('navigation', { name: '开局创建步骤' })).not.toBeVisible();
  await expect(profile.getByLabel('姓名', { exact: true })).not.toBeVisible();
  await page.getByRole('searchbox', { name: '搜索种族', exact: true }).fill('人族');
  await assertNoHorizontalOverflow(page, 'atomic directory');
  await capture(page, testInfo, 'atomic');
  await page.getByRole('button', { name: /^选用人族，来自/u }).click();
  await expect(profile.getByLabel('种族', { exact: true })).toHaveValue('人族');
  await expect(raceTrigger).toBeFocused();
  await expect(page.getByRole('link', { name: '重塑仙缘，返回人物与模式' })).toBeVisible();
  await expect(raceTrigger).toBeInViewport({ ratio: 1 });
  await expect(profile.getByRole('textbox', { name: /^姓名/u })).toHaveValue('青禾');
  await expect(profile.getByLabel('身份', { exact: true })).toHaveValue('山门前的游方散修');
  for (const field of preserved) await expect(profile.getByLabel(field.label, { exact: true })).toHaveValue(field.value);
  await expect(page.getByRole('group', { name: '开局模式' }).getByRole('button', { name: '简单', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await assertNoHorizontalOverflow(page, 'applied race atom');

  await raceTrigger.click();
  await page.getByRole('searchbox', { name: '搜索种族', exact: true }).fill('没有这种族');
  await expect(page.getByText(/无匹配项/u)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(raceTrigger).toBeFocused();
  await expect(profile.getByLabel('种族', { exact: true })).toHaveValue('人族');

  await raceTrigger.click();
  await page.getByRole('button', { name: '保存与导入', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '保存与导入' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: '种族预设', level: 1 })).not.toBeVisible();
  await expect(raceTrigger).toBeFocused();

  await goToStep(page, '修行与气运');
  await goToStep(page, '道侣');
  await goToStep(page, '情景与开场');
  await page.getByRole('textbox', { name: /开场情景/u }).fill('晨光越过山门，青禾准备沿石阶启程。');
  await goToStep(page, '人物与模式');
  await expect(page.getByRole('textbox', { name: /^姓名/u })).toHaveValue('青禾');
  await expect(page.getByLabel('种族', { exact: true })).toHaveValue('人族');
  await goToStep(page, '情景与开场');
  await expect(page.getByRole('textbox', { name: /开场情景/u })).toHaveValue('晨光越过山门，青禾准备沿石阶启程。');

  const saveTrigger = page.getByRole('button', { name: '保存与导入', exact: true });
  await saveTrigger.click();
  const dialog = page.getByRole('dialog', { name: '保存与导入' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await expect(dialog.getByRole('button', { name: ccText('Save local draft'), exact: true })).toBeDisabled();
  await assertNoHorizontalOverflow(page, 'save dialog');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(saveTrigger).toBeFocused();
  await assertReadOnly(page, observations);
});

test('the gallery help panel stays within the page and step explanations are shown inline', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  const modes = page.getByRole('group', { name: '开局模式' });
  await modes.getByRole('button', { name: '普通', exact: true }).click();
  await expect(modes.getByRole('button', { name: '普通', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(modes.getByRole('button', { name: '普通', exact: true })).toHaveAccessibleDescription(/抽 10 次/u);
  await goToStep(page, '情景与开场');
  await expect(page.getByRole('button', { name: '情景生成', exact: true })).toHaveAccessibleDescription(/情景可留空/u);
  await page.getByRole('button', { name: '工坊预设', exact: true }).click();
  const trigger = page.getByRole('button', { name: '查看工坊预设详情', exact: true });
  await trigger.click();
  const note = page.getByRole('note');
  await expect(note).toBeVisible();
  const bounds = await note.boundingBox();
  expect(bounds!.x, 'help: left edge').toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width, 'help: right edge').toBeLessThanOrEqual(page.viewportSize()!.width);
  await assertNoHorizontalOverflow(page, 'gallery help');
  await capture(page, testInfo, 'gallery-help');
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('heading', { name: '工坊预设', level: 1, exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await assertReadOnly(page, observations);
});

test('gallery search stays local and returns to the actual creator form', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  await page.getByRole('button', { name: '工坊预设', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工坊预设', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: '青丘来客', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '山门散修', exact: true })).toBeVisible();
  await assertNoHorizontalOverflow(page, 'gallery');
  await capture(page, testInfo, 'gallery');

  const search = page.getByRole('searchbox', { name: '搜索预设', exact: true });
  await search.fill('沈知微');
  await expect(page.getByRole('heading', { name: '山门散修', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '青丘来客', exact: true })).toHaveCount(0);
  await assertNoHorizontalOverflow(page, 'filtered gallery');
  await search.fill('没有匹配的仙缘名称');
  await expect(page.getByText(/无匹配预设/u)).toBeVisible();
  await search.fill('');
  await page.getByRole('button', { name: '局部组合', exact: true }).click();
  await expect(page.getByText(/暂无局部组合预设/u)).toBeVisible();
  await page.getByRole('button', { name: '完整开局', exact: true }).click();
  await search.fill('沈知微');
  await page.getByRole('button', { name: ccText('Load opening'), exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^姓名/u })).toHaveValue('沈知微');
  await expect(page.getByLabel('种族', { exact: true })).toHaveValue('人族');
  await expect(page.getByRole('group', { name: '开局模式' }).getByRole('button', { name: '普通', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await assertNoHorizontalOverflow(page, 'loaded complete preset');
  await assertReadOnly(page, observations);
});

test('auto-sized Tavern iframe keeps navigation and footer reachable without growing the host page', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const demoUrl = String(testInfo.project.use.baseURL);
  const hostUrl = new URL('/embedded-layout', demoUrl).href;
  await page.route(hostUrl, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}iframe{display:block;width:100%;border:0}main{height:90dvh;overflow:auto}</style>
    <main aria-label="酒馆聊天"><iframe title="开局创建器"></iframe></main>
    <script>
      const frame = document.querySelector('iframe');
      function viewport() { frame.contentDocument.documentElement.style.setProperty('--TH-viewport-height', innerHeight + 'px'); }
      frame.onload = () => {
        viewport();
        // The helper measures body.scrollHeight and feeds it back into iframe height.
        new ResizeObserver(() => { frame.style.height = frame.contentDocument.body.scrollHeight + 'px'; }).observe(frame.contentDocument.body);
      };
      addEventListener('resize', viewport);
      frame.src = ${JSON.stringify(demoUrl)};
    </script>` }));
  await page.goto(hostUrl);
  const creator = page.frameLocator('iframe[title="开局创建器"]');
  await chooseChinese(creator);
  // Tavern's rendered background wins over an inconsistent UA color-scheme.
  await page.evaluate(() => { document.body.style.backgroundColor = '#f5f4f0'; document.documentElement.style.colorScheme = 'dark'; });
  await expect(creator.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => { document.body.style.backgroundColor = '#101010'; });
  await expect(creator.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await expect(creator.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expect(creator.locator('html')).toHaveAttribute('data-theme', 'dark');
  const nav = creator.getByRole('navigation', { name: '开局创建步骤' });
  // Wide frames keep Start game in the overview; narrow ones put Next or Start game in the dock.
  const next = creator.getByRole('button', { name: /^下一步|^开始游戏/u });
  await expect(nav).toBeVisible();
  await expect(next).toBeInViewport({ ratio: 1 });
  await creator.getByRole('textbox', { name: '容貌描述', exact: true }).fill('清风拂过衣袖。');
  await expect(nav).toBeInViewport({ ratio: 1 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await nav.getByRole('button', { name: '02 修行与气运', exact: true }).click();
  await expect(creator.getByRole('heading', { name: '修行与气运', level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(nav).toBeInViewport({ ratio: 1 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: testInfo.outputPath('embedded-training.png') });
  await creator.getByRole('button', { name: '工坊预设', exact: true }).click();
  await expect(creator.getByRole('button', { name: '返回编辑', exact: true })).toBeInViewport({ ratio: 1 });
  await creator.getByRole('button', { name: '返回编辑', exact: true }).click();
  await expect(nav).toBeInViewport({ ratio: 1 });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width, height: Math.floor(viewport.height * .7) });
  await expect(next).toBeInViewport({ ratio: 1 });
  const chat = page.getByRole('main', { name: '酒馆聊天' });
  await expect.poll(() => chat.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
  expect(errors).toEqual([]);
});

test('profile preset details use the full card width and open their full text in place', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  await page.getByRole('button', { name: '人物资料预设', exact: true }).click();
  const candidate = page.getByRole('article', { name: '林青', exact: true });
  await expect(candidate.getByRole('heading', { name: '林青', exact: true })).toHaveCount(1);
  await expect(candidate.getByText('种族', { exact: true })).toBeVisible();
  await expect(candidate.getByText('灵根', { exact: true })).toBeVisible();
  const identity = candidate.getByRole('group', { name: '身份说明', exact: true });
  // The reveal stays under the text it opens and only changes its label.
  await identity.getByRole('button', { name: '展开全文', exact: true }).click();
  await expect(identity.getByRole('button', { name: '收起全文', exact: true })).toHaveAttribute('aria-expanded', 'true');
  const paragraph = identity.getByRole('paragraph');
  await expect(paragraph).toBeVisible();
  const fullText = await paragraph.innerText();
  expect(fullText).toContain('\n\n');
  await expect(candidate.getByText(fullText, { exact: true })).toHaveCount(1);
  const cardBounds = await candidate.boundingBox();
  const textBounds = await paragraph.boundingBox();
  expect(textBounds!.width, 'expanded prose should not reserve a side column for the select button')
    .toBeGreaterThan(cardBounds!.width * .9);
  await assertNoHorizontalOverflow(page, 'expanded profile');
  await capture(page, testInfo, 'profile-details');
  await identity.getByRole('button', { name: '收起全文', exact: true }).click();
  await candidate.getByRole('button', { name: /^选用林青，来自/u }).click();
  await expect(page.getByLabel('身份', { exact: true })).toHaveValue(fullText);

  await page.getByRole('button', { name: '工坊预设', exact: true }).click();
  const preset = page.getByRole('article', { name: '青丘来客', exact: true });
  await preset.getByRole('button', { name: /详情/u }).click();
  await expect(preset.getByRole('heading', { name: '人物资料', exact: true })).toBeVisible();
  await expect(preset.getByText(fullText, { exact: true })).toHaveCount(1);
  await expect(preset.getByText('暮色渐深，你来到山门前。腰间旧玉微微发暖，一封未署名的请帖指向了青丘。', { exact: true })).toHaveCount(1);
  await assertNoHorizontalOverflow(page, 'expanded complete preset');
  await capture(page, testInfo, 'complete-preset-details');
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await assertReadOnly(page, observations);
});

const { name: sampleFortune, desc: fortuneDescription } = getOpeningBuiltinData(DEFAULT_OPENING_CORE_VERSION).restrictedFortunePresets[0]!;

test('shared light and dark themes retain edits and fortunes read in full before and after picking', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const observations = await openDemo(page);
  await page.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  await goToStep(page, '修行与气运');
  const freeSelection = page.getByRole('button', { name: '自由选择', exact: true });
  await freeSelection.click();
  await expect(freeSelection).toHaveAttribute('aria-pressed', 'true');
  const board = page.getByRole('region', { name: '气运', exact: true });
  const row = board.getByRole('button', { name: sampleFortune, exact: true });
  const option = board.getByRole('button', { name: `选择${sampleFortune}`, exact: true });
  await expect(row).toHaveAccessibleDescription(fortuneDescription);
  await row.focus();
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await option.focus();
  await page.keyboard.press('Space');
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  const chosen = board.getByRole('region', { name: /^已选气运/u });
  await expect(chosen.getByText(fortuneDescription)).toBeVisible();
  await expect(chosen.getByRole('button', { name: `移除${sampleFortune}`, exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索原版气运' }).fill(sampleFortune);
  await expect(option).toBeVisible();
  await capture(page, testInfo, 'fortunes-dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await capture(page, testInfo, 'fortunes-light');
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'false');
  await assertNoHorizontalOverflow(page, 'fortune board light');
  await goToStep(page, '人物与模式');
  await expect(page.getByRole('textbox', { name: '姓名', exact: true })).toHaveValue('青禾');
  await capture(page, testInfo, 'profile-light');
  await page.getByRole('button', { name: '工坊预设', exact: true }).click();
  await capture(page, testInfo, 'gallery-light');
  await page.getByRole('button', { name: '返回编辑', exact: true }).click();
  await page.getByRole('button', { name: '保存与导入', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await capture(page, testInfo, 'save-light');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await assertNoHorizontalOverflow(page, 'theme switch');
  await assertReadOnly(page, observations);
});

test('touch users open, read and toggle a fortune and open the overview sheet', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-390', 'One touch viewport covers the same interaction contract.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'light', baseURL: String(testInfo.project.use.baseURL) });
  try {
    const page = await context.newPage();
    const observations = await openDemo(page);
    await goToStep(page, '修行与气运');
    await page.getByRole('button', { name: '自由选择', exact: true }).tap();
    const board = page.getByRole('region', { name: '气运', exact: true });
    const row = board.getByRole('button', { name: sampleFortune, exact: true });
    await row.tap();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    const option = board.getByRole('button', { name: `选择${sampleFortune}`, exact: true });
    await option.tap();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await expect(board.getByRole('region', { name: /^已选气运/u }).getByText(fortuneDescription)).toBeVisible();
    await capture(page, testInfo, 'touch-fortune-light');
    await option.tap();
    await expect(option).toHaveAttribute('aria-pressed', 'false');
    const dock = page.getByRole('button', { name: '打开开局总览', exact: true });
    await dock.tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeInViewport();
    await expect(sheet.getByRole('button', { name: /开始游戏/u })).toBeDisabled();
    await capture(page, testInfo, 'overview-sheet-light');
    await sheet.getByRole('button', { name: '关闭开局总览', exact: true }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(dock).toBeFocused();
    expect(observations.errors).toEqual([]);
  } finally { await context.close(); }
});

test('the narrow overview sheet keeps keyboard and pointer input inside it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-390', 'One phone width covers the modal sheet; wide frames show the overview beside the editor.');
  const observations = await openDemo(page);
  const heading = page.getByRole('heading', { name: '人物与模式', exact: true, level: 1 });
  const name = page.getByRole('textbox', { name: '姓名', exact: true });
  const typed = await name.inputValue();
  const next = page.getByRole('button', { name: /^下一步/u });
  const nextBox = (await next.boundingBox())!;
  const saveBox = (await page.getByRole('button', { name: '保存与导入', exact: true }).boundingBox())!;
  const dock = page.getByRole('button', { name: '打开开局总览', exact: true });
  await dock.click();
  const close = page.getByRole('button', { name: '关闭开局总览', exact: true });
  const sheet = page.getByRole('dialog').filter({ has: close });
  await expect(close).toBeFocused();
  // Tab and Shift+Tab wrap inside the sheet: focus never reaches the top bar, editor or dock, nor leaves the frame.
  const focusStaysInSheet = () => sheet.evaluate((element) => element.contains(document.activeElement));
  await page.keyboard.press('Shift+Tab');
  expect(await focusStaysInSheet(), 'Shift+Tab from the first control').toBe(true);
  await page.keyboard.type('青禾');
  await expect(name).toHaveValue(typed);
  for (let press = 0; press < 16; press += 1) {
    await page.keyboard.press('Tab');
    expect(await focusStaysInSheet(), `Tab ${press + 1}`).toBe(true);
  }
  // Taps where the top bar's Save and import and the dock's Next action sit reach nothing behind the sheet.
  for (const box of [saveBox, nextBox]) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('dialog', { name: '保存与导入', exact: true })).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(dock).toBeFocused();
  await expect(heading).toBeVisible();
  expect(observations.errors).toEqual([]);
});

test.describe('accepted values at their limits keep the controls inside the frame', () => {
  // The page runs in English; names come from the same catalog.
  test.use({ locale: 'en-US' });
  test.beforeAll(() => { creatorLocale.value = 'en'; });

  /** A one-line attribute at its limit, in CJK text with no break opportunity between its words. */
  const longLine = '太虚剑意'.repeat(OPENING_LINE_MAX_LENGTH).slice(0, OPENING_LINE_MAX_LENGTH);
  /** The longest stable version the Workshop accepts: every component at the largest safe integer. */
  const longestVersion = workshopDymodVersionSchemaV1.parse(Array(3).fill(Number.MAX_SAFE_INTEGER).join('.'));

  /** These layouts change at the phone and wide breakpoints only, so each check runs at the widths it names. */
  function runAt(testInfo: TestInfo, projects: readonly string[]) {
    test.skip(!projects.includes(testInfo.project.name), `Covered at ${projects.join(', ')}.`);
  }

  async function openEditor(page: Page) {
    await page.goto('');
    await expect(page.getByRole('heading', { name: ccText('Character and mode'), level: 1 })).toBeVisible();
  }

  async function openStep(page: Page, title: CreatorMessageKey) {
    await page.getByRole('navigation', { name: ccText('Opening setup steps') }).getByRole('button', { name: ccText(title) }).click();
    await expect(page.getByRole('heading', { name: ccText(title), level: 1 })).toBeVisible();
  }

  test('double-clicking Start keeps the opening running with Stop above the original click target', async ({ page }, testInfo) => {
    runAt(testInfo, ['message-280', 'mobile-390', 'desktop-1440']);
    type DemoWindow = typeof window & { openingCalls: { start: number; cancel: number } };
    type Creator = { mountCharacterCreator: typeof mountCharacterCreator };
    await page.addInitScript(({ coreVersion, cancelled }) => {
      const calls = { start: 0, cancel: 0 };
      (window as DemoWindow).openingCalls = calls;
      let creator: Creator;
      Object.defineProperty(window, 'DaoYuanCharacterCreator', {
        configurable: true,
        get: () => creator,
        set(api: Creator) {
          const mount = api.mountCharacterCreator;
          api.mountCharacterCreator = (element, options) => {
            let notify!: Parameters<typeof options.host.subscribe>[0];
            let rejectStart!: (reason: unknown) => void;
            const host: typeof options.host = {
              ...options.host,
              target: { avatar: 'demo.png', chatId: 'demo', characterName: 'Lin', coreVersion, messageId: 0, swipeId: 0 },
              subscribe(listener) { notify = listener; return () => {}; },
              start() {
                calls.start++;
                return new Promise<void>((_, reject) => {
                  rejectStart = reject;
                  void Promise.resolve().then(() => notify({ type: 'operation-state', cancellable: true }));
                });
              },
              cancel() { calls.cancel++; rejectStart(cancelled); return true; },
            };
            return mount(element, { ...options, host });
          };
          creator = api;
        },
      });
    }, { coreVersion: DEFAULT_OPENING_CORE_VERSION, cancelled: { ...new HostOperationEndedError('cancelled') } });

    const calls = () => page.evaluate(() => (window as DemoWindow).openingCalls);
    const surfaces = testInfo.project.name === 'desktop-1440' ? ['aside'] : ['dock', 'sheet'];
    for (const surface of surfaces) {
      await openEditor(page);
      if (surface !== 'aside') await openStep(page, 'Scene and opening');
      if (surface === 'sheet') await page.getByRole('button', { name: ccText('Open opening overview') }).click();
      const controls = surface === 'dock' ? page : page.getByRole(surface === 'sheet' ? 'dialog' : 'complementary');
      const start = controls.getByRole('button', { name: ccText('Start game') });
      await start.hover();
      // Hover can finish while the sheet is still sliding into place.
      if (surface === 'sheet') await settleAnimations(page);
      const startBox = (await start.boundingBox())!;
      await start.dblclick();
      const starting = controls.getByRole('button', { name: ccText('Starting story…') });
      const stop = controls.getByRole('button', { name: ccText('Stop') });
      await expect(starting).toBeDisabled();
      await expect(stop).toBeVisible();
      expect(await calls()).toEqual({ start: 1, cancel: 0 });
      expect((await starting.boundingBox())!.y).toBe(startBox.y);
      const stopBox = (await stop.boundingBox())!;
      expect(stopBox.y + stopBox.height).toBeLessThanOrEqual(startBox.y);
      await expectNoPageOverflow(page);

      await stop.click();
      await expect(page.getByRole('button', { name: ccText('Start game') })).toBeEnabled();
      expect(await calls()).toEqual({ start: 1, cancel: 1 });
    }
  });

  test('a short overview with unfinished fields keeps its close and completion buttons reachable', async ({ page }, testInfo) => {
    runAt(testInfo, ['message-280']);
    await openEditor(page);
    await page.getByRole('textbox', { name: ccText('Name'), exact: true }).fill('');
    await page.getByRole('button', { name: ccText('Hard'), exact: true }).click();
    await openStep(page, 'Scene and opening');
    await page.getByRole('button', { name: ccText('Fixed opening'), exact: true }).click();
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 320 });
    const toggle = page.getByRole('button', { name: ccText('Open opening overview') });
    const sheet = page.getByRole('dialog');
    await toggle.click();
    const close = sheet.getByRole('button', { name: ccText('Close opening overview') });
    await expect(close).toBeInViewport({ ratio: 1 });
    await close.click();
    await toggle.click();
    await sheet.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Scene and opening') }) }).click();
    await expect(page.getByRole('textbox', { name: ccText('First turn text') })).toBeFocused();
  });

  function textBounds(locator: Locator) {
    return locator.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x, y, width, height };
    });
  }

  test('rolled spirit roots stay readable beside the roll count and reroll button', async ({ page }, testInfo) => {
    runAt(testInfo, ['mobile-390', 'tablet-768']);
    await openEditor(page);
    await page.getByRole('group', { name: ccText('Opening mode') }).getByRole('button', { name: ccText('Normal'), exact: true }).click();
    const roll = page.getByRole('region', { name: ccText('Spirit root'), exact: true });
    // Sample opposite ends of the pool so the reroll also shows the previous result.
    await page.evaluate(() => { Math.random = () => 0; });
    await roll.getByRole('button', { name: ccText('Roll spirit root') }).click();
    const results = roll.getByRole('paragraph');
    const first = await results.innerText();
    const reroll = roll.getByRole('button', { name: ccText('Reroll spirit root') });
    await page.evaluate(() => { Math.random = () => 1 - Number.EPSILON; });
    await reroll.click();

    const history = roll.getByLabel(ccText('Earlier results: {results}', { results: first }), { exact: true });
    const text = await textBounds(results);
    await expectDisjoint(text, roll.getByRole('img'));
    await expectDisjoint(text, reroll);
    await expectContainedHorizontally(text, results);
    await expectContainedHorizontally(await textBounds(history), history);
    await expectContained(results, roll);
  });

  test('Undo and Workshop presets keep separate click targets in a narrow header', async ({ page }, testInfo) => {
    runAt(testInfo, ['message-280', 'mobile-360']);
    await openEditor(page);
    const undo = page.getByRole('button', { name: ccText('Undo'), exact: true });
    const presets = page.getByRole('button', { name: ccText('Workshop presets'), exact: true });
    await expectDisjoint(undo, presets);
    await expect(presets).toBeInViewport({ ratio: 1 });
  });

  test('preset type labels fit their own buttons in a narrow message', async ({ page }, testInfo) => {
    runAt(testInfo, ['message-280']);
    await openEditor(page);
    await page.getByRole('button', { name: ccText('Workshop presets'), exact: true }).click();
    const types = page.getByRole('group', { name: ccText('Preset type') });
    const complete = types.getByRole('button', { name: ccText('Complete opening'), exact: true });
    const partial = types.getByRole('button', { name: ccText('Partial combination'), exact: true });
    await partial.click();
    for (const type of [complete, partial]) await expectContainedHorizontally(await textBounds(type), type);
  });

  test('a long technique name stays inside its overview row', async ({ page }, testInfo) => {
    runAt(testInfo, ['desktop-1440']);
    await openEditor(page);
    await openStep(page, 'Training and fortune');
    await page.getByRole('button', { name: ccText('Add technique'), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: ccText('Add technique') });
    const name = 'W'.repeat(OPENING_NAME_MAX_LENGTH);
    await dialog.getByRole('textbox', { name: ccText('Technique name') }).fill(name);
    await dialog.getByRole('button', { name: ccText('Add'), exact: true }).click();
    const row = page.getByRole('complementary').getByRole('button', { name: ccText('Edit techniques') });
    await expectContained(await textBounds(row.getByText(name, { exact: true })), row);
  });

  for (const [length, race, gender] of [['long', longLine, longLine], ['short', '狐族', '女']] as const) {
    test(`a ${length} race and gender keep the editor and the overview inside the frame`, async ({ page }, testInfo) => {
      runAt(testInfo, ['mobile-390', 'desktop-1440']);
      await openEditor(page);
      const raceField = page.getByLabel(ccText('Race'), { exact: true });
      await raceField.fill(race);
      await page.getByLabel(ccText('Gender'), { exact: true }).fill(gender);
      // A real pointer still reaches the field, so the editor kept its width, and the draft keeps the whole value.
      await raceField.click();
      await expect(raceField).toBeFocused();
      await expect(raceField).toHaveValue(race);
      // Wide frames show the overview beside the editor; narrow ones open it as a sheet from the dock.
      let overview = page.getByRole('complementary');
      if (testInfo.project.name !== 'desktop-1440') {
        await page.getByRole('button', { name: ccText('Open opening overview') }).click();
        overview = page.getByRole('dialog');
      }
      await expectContained(overview, { x: 0, y: 0, ...page.viewportSize()! });
      await expectContained(overview.getByText(`${race} · ${gender}`, { exact: true }), overview);
      await expect(overview.getByRole('button', { name: ccText('Start game') })).toBeInViewport({ ratio: 1 });
      await expectNoPageOverflow(page);
    });
  }

  const items = [
    { kind: 'technique', step: 'Training and fortune', add: 'Add technique', name: '青灯丹诀', nameField: 'Technique name', attribute: 'Type', short: '心法' },
    { kind: 'companion', step: 'Companions', add: 'Add companion', name: '苏晚', nameField: 'Name', attribute: 'Race', short: '人族' },
  ] as const;
  for (const item of items) {
    for (const length of ['long', 'short'] as const) {
      test(`a ${length} ${item.kind} ${item.attribute.toLowerCase()} stays inside its item and keeps the item's actions reachable`, async ({ page }, testInfo) => {
        runAt(testInfo, ['mobile-390', 'desktop-1440']);
        const value = length === 'long' ? longLine : item.short;
        await openEditor(page);
        await openStep(page, item.step);
        await page.getByRole('button', { name: ccText(item.add), exact: true }).click();
        const form = page.getByRole('dialog', { name: ccText(item.add) });
        await form.getByRole('textbox', { name: ccText(item.nameField) }).fill(item.name);
        await form.getByLabel(ccText(item.attribute), { exact: true }).fill(value);
        await form.getByRole('button', { name: ccText('Add'), exact: true }).click();
        const entry = page.getByRole('article').filter({ has: page.getByRole('button', { name: item.name, exact: true }) });
        const attribute = entry.getByText(value);
        // The text fits its own line box as well as the item, so none of it runs past the item's edge.
        await expectNoOverflow(attribute);
        await expectContained(attribute, entry);
        await expectNoOverflow(page.getByRole('main'));
        const edit = entry.getByRole('button', { name: `${ccText('Edit ')}${item.name}`, exact: true });
        await expectContained(edit, entry);
        await edit.click();
        await expect(page.getByRole('dialog').getByLabel(ccText(item.attribute), { exact: true })).toHaveValue(value);
      });
    }
  }

  /**
   * The demo's directory client stands in for the Workshop network boundary. Before the creator mounts, every
   * source it lists takes `version`, as a directory listing those packages at that version would.
   */
  async function listSourcesAt(page: Page, version: string) {
    await page.addInitScript((sourceVersion) => {
      type Mount = (element: HTMLElement, options: { directoryClient: { getSnapshot(): { directory: { data: { sources: { version: string }[] } } | null } } }) => unknown;
      let creator: { mountCharacterCreator: Mount } | undefined;
      Object.defineProperty(window, 'DaoYuanCharacterCreator', {
        configurable: true,
        get: () => creator,
        set(value: { mountCharacterCreator: Mount }) {
          const mount = value.mountCharacterCreator;
          value.mountCharacterCreator = (element, options) => {
            for (const source of options.directoryClient.getSnapshot().directory?.data.sources ?? []) source.version = sourceVersion;
            return mount(element, options);
          };
          creator = value;
        },
      });
    }, version);
  }

  for (const [length, version] of [['the longest accepted', longestVersion], ['a short', '1.0.0']] as const) {
    test(`View source stays reachable beside ${length} source version`, async ({ page }, testInfo) => {
      runAt(testInfo, ['message-280', 'mobile-390', 'desktop-1440']);
      await listSourcesAt(page, version);
      await openEditor(page);
      await page.getByRole('button', { name: ccText('Workshop presets'), exact: true }).click();
      const preset = page.getByRole('region', { name: ccText('Complete openings and partial combinations') }).getByRole('article').first();
      const source = preset.getByRole('link', { name: ccText('View source') });
      const shown = preset.getByText(version, { exact: true });
      await expectContained(shown, preset);
      // The whole version is shown: no part of it is clipped or scrolled away.
      await expectNoOverflow(shown);
      const load = preset.getByRole('button', { name: ccText('Load opening') });
      for (const action of [source, load, preset.getByRole('button', { name: ccText('Details') })]) await expectContained(action, preset);
      await load.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(source).toBeFocused();
      // A real pointer click opens the source page; the test answers it locally.
      const address = await source.getAttribute('href');
      await page.context().route(address!, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Source</title>' }));
      const opened = page.waitForEvent('popup');
      await source.click();
      await expect(await opened).toHaveURL(address!);
      await expectNoPageOverflow(page);
    });
  }
});
