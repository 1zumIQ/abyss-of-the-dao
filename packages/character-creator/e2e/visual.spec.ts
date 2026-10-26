import { expect, test, type Page, type TestInfo } from '@playwright/test';

// The compiled debug document mounts the production Vue SFC with explicit
// read-only demonstration data. Actual Tavern writes have a separate suite.
type Observations = { errors: string[]; requests: Array<{ method: string; url: string; type: string }> };

test.beforeAll(() => {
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
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh');
  await expect(page.getByRole('heading', { name: '人物与模式', exact: true })).toBeVisible();
  const name = page.getByRole('textbox', { name: '姓名', exact: true });
  await expect(name).toBeEditable();
  await expect(name).toHaveJSProperty('required', true);
  return observations;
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
  await goToStep(page, '开局总览');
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
  await expect(page.getByText(/没有匹配的选项/u)).toBeVisible();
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
  await expect(dialog.getByRole('button', { name: '保存本机草稿', exact: true })).toBeDisabled();
  await assertNoHorizontalOverflow(page, 'save dialog');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(saveTrigger).toBeFocused();
  await assertReadOnly(page, observations);
});

test('help panels stay within the page and close without leaving the current view', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  async function checkHelp(label: string, screenshot?: string) {
    const trigger = page.getByRole('button', { name: `查看${label}详情`, exact: true });
    await trigger.click();
    const note = page.getByRole('note');
    await expect(note).toBeVisible();
    const bounds = await note.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x, `${label}: left edge`).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width, `${label}: right edge`).toBeLessThanOrEqual(page.viewportSize()!.width);
    await assertNoHorizontalOverflow(page, `${label} help`);
    if (screenshot) await capture(page, testInfo, screenshot);
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }

  await checkHelp('开局模式');
  await page.getByRole('group', { name: '开局模式' }).getByRole('button', { name: '普通', exact: true }).click();
  await goToStep(page, '修行与气运');
  await checkHelp('自选气运');
  await goToStep(page, '道侣');
  await checkHelp('道侣限制');
  await goToStep(page, '情景与开场');
  await checkHelp('开场方式');
  await page.getByRole('button', { name: '工坊预设', exact: true }).click();
  await checkHelp('工坊预设', 'gallery-help');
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
  await expect(page.getByText(/没有匹配的预设/u)).toBeVisible();
  await search.fill('');
  await page.getByRole('button', { name: '局部组合', exact: true }).click();
  await expect(page.getByText(/暂无局部组合预设/u)).toBeVisible();
  await page.getByRole('button', { name: '完整开局', exact: true }).click();
  await search.fill('沈知微');
  await page.getByRole('button', { name: '载入开局', exact: true }).click();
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
  await creator.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh');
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
  const next = creator.getByRole('button', { name: /^下一步/u });
  await expect(nav).toBeVisible();
  await expect(next).toBeInViewport({ ratio: 1 });
  await creator.getByRole('textbox', { name: '容貌描述', exact: true }).fill('清风拂过衣袖。');
  await expect(nav).toBeInViewport({ ratio: 1 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await next.click();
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

test('profile preset details use the full card width and replace their excerpt when expanded', async ({ page }, testInfo) => {
  const observations = await openDemo(page);
  await page.getByRole('button', { name: '人物资料预设', exact: true }).click();
  const candidate = page.getByRole('article', { name: '林青', exact: true });
  await expect(candidate.getByRole('heading', { name: '林青', exact: true })).toHaveCount(1);
  await expect(candidate.getByText('种族', { exact: true })).toBeVisible();
  await expect(candidate.getByText('灵根', { exact: true })).toBeVisible();
  const identity = candidate.getByRole('group', { name: '身份说明', exact: true });
  await identity.getByText('展开全文', { exact: true }).click();
  await expect(identity.getByText('展开全文', { exact: true })).not.toBeVisible();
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
  await identity.getByText('收起全文', { exact: true }).click();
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

test('shared light and dark themes retain edits and compact fortune details support hover and focus', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const observations = await openDemo(page);
  await page.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  await goToStep(page, '修行与气运');
  await page.getByLabel('自由选择', { exact: true }).check();
  const option = page.getByRole('button', { name: '天命大反派', exact: true });
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).not.toBeVisible();
  await option.hover();
  await expect(tooltip).toContainText('心性狠辣');
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  // Traverse the real pointer path; locator.hover() jumps over non-interactive gaps.
  const descriptionBounds = await tooltip.boundingBox();
  if (!descriptionBounds) throw new Error('The fortune description is not visible');
  await page.mouse.move(
    descriptionBounds.x + descriptionBounds.width / 2,
    descriptionBounds.y + descriptionBounds.height / 2,
    { steps: 40 },
  );
  await expect(tooltip).toBeVisible();
  await page.getByRole('heading', { name: '修行与气运', exact: true, level: 1 }).hover();
  await expect(tooltip).not.toBeVisible();
  await option.hover();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tooltip).not.toBeVisible();
  await option.focus();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press('Space');
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(tooltip).not.toBeVisible();
  await page.getByRole('searchbox', { name: '搜索原版气运' }).focus();
  await expect(tooltip).not.toBeVisible();
  await capture(page, testInfo, 'fortunes-dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await capture(page, testInfo, 'fortunes-light');
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'false');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  await capture(page, testInfo, 'fortune-details-light');
  await page.keyboard.press('Escape');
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

test('touch users can read, dismiss, and toggle a fortune without hover', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-390', 'One touch viewport covers the same interaction contract.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'light', baseURL: String(testInfo.project.use.baseURL) });
  try {
    const page = await context.newPage();
    const observations = await openDemo(page);
    await goToStep(page, '修行与气运');
    await page.getByLabel('自由选择', { exact: true }).check();
    const option = page.getByRole('button', { name: '天命大反派', exact: true });
    await option.tap();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('tooltip')).toContainText('心性狠辣');
    await expect(page.getByRole('tooltip')).toBeInViewport({ ratio: 1 });
    await capture(page, testInfo, 'touch-fortune-light');
    await page.getByRole('searchbox', { name: '搜索原版气运' }).tap();
    await expect(page.getByRole('tooltip')).not.toBeVisible();
    await option.tap();
    await expect(option).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('tooltip')).toBeVisible();
    expect(observations.errors).toEqual([]);
  } finally { await context.close(); }
});
