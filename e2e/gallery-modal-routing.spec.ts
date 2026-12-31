import { expect, test, type Locator, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain';
import { modalMessages } from '@daoyuan/modal/messages';
import { wikiCharacterPage, wikiGallery, wikiGalleryState, wikiModal, wikiVersionSelect } from './fixtures/app-copy';
import { changelogUpdateLink } from './fixtures/changelog';
import { copy } from './fixtures/copy';

const modal = copy(modalMessages);

const TARGET_NAME = '林若悠';
const TARGET_NAME_SEGMENT = encodeURIComponent(TARGET_NAME);
const BACKGROUND_PATH = `/v51?q=${TARGET_NAME_SEGMENT}`;
const V51_CHARACTER_PATH = `/v51/characters/${TARGET_NAME_SEGMENT}`;
const V50_CHARACTER_PATH = `/v50/characters/${TARGET_NAME_SEGMENT}`;
const V49_CHARACTER_PATH = `/v49/characters/${TARGET_NAME_SEGMENT}`;
const V51_LORE_PATH = '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';
const V50_LORE_PATH = '/v50/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';
const V49_LORE_PATH = '/v49/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';
const V49_CULTIVATION_LORE_PATH = '/v49/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F';
const EMBED_SOURCE_NAME = '白小纯';
const EMBED_TARGET_NAME = '侯小妹';
const EMBED_SOURCE_PATH = `/embed/v53/characters/${encodeURIComponent(EMBED_SOURCE_NAME)}`;
const EMBED_TARGET_PATH = `/embed/v53/characters/${encodeURIComponent(EMBED_TARGET_NAME)}`;

async function expectLocation(page: Page, pathname: string, search = '', timeout?: number) {
  await expect.poll(() => {
    const url = new URL(page.url());
    return `${url.pathname}${url.search}`;
  }, { timeout }).toBe(`${pathname}${search}`);
}

async function expandModalDetails(dialog: Locator) {
  // The cue belongs to the dialog through aria-owns, outside its DOM subtree.
  await dialog.page().getByRole('button', { name: wikiModal('expandDetails'), exact: true }).click();
}

async function expectModalRouteReady(
  page: Page,
  accessibleName: string,
  pathname: string,
): Promise<Locator> {
  // A cold modal loads its client modules before replacing the transport URL.
  await expectLocation(page, pathname, '', 20_000);
  const dialog = page.getByRole('dialog', { name: accessibleName, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectLoreBodyScrolls(page: Page, dialog: Locator) {
  const finalHeading = dialog.getByRole('heading', { name: '终极之境' });
  await expect(finalHeading).not.toBeInViewport();
  await dialog.getByRole('heading', { name: '核心规则：境界序列' }).hover();
  await page.mouse.wheel(0, 900);
  await expect(finalHeading).toBeInViewport();
}

function requestedModalRoute(
  requestedUrls: readonly string[],
  pathname: string,
): boolean {
  return requestedUrls.some((requestedUrl) => {
    const url = new URL(requestedUrl);
    return decodeURIComponent(url.pathname) === `/modal${pathname}`
      && url.searchParams.has('_rsc')
      && url.searchParams.get('q') === null;
  });
}

test('Embed touch navigation reuses one RSC identity and preserves portrait history', async ({ page }) => {
  const targetRscRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      decodeURIComponent(url.pathname) === `/embed/v53/characters/${EMBED_TARGET_NAME}`
      && url.searchParams.has('_rsc')
    ) {
      targetRscRequests.push(request.url());
    }
  });

  await page.goto(`${EMBED_SOURCE_PATH}?portrait=male`, { waitUntil: 'domcontentloaded' });
  const sourceDialog = page.getByRole('dialog', { name: EMBED_SOURCE_NAME, exact: true });
  await expect(sourceDialog).toBeVisible();
  await expandModalDetails(sourceDialog);
  await expectLocation(page, EMBED_SOURCE_PATH, '?portrait=male');

  await sourceDialog.getByRole('link', { name: EMBED_TARGET_NAME, exact: true }).tap();

  // The target has no alternate gender portrait, so its URL drops this choice.
  await expectLocation(page, EMBED_TARGET_PATH);
  await expect(page.getByRole('dialog', { name: EMBED_TARGET_NAME, exact: true })).toBeVisible();
  await expect.poll(() => targetRscRequests).toHaveLength(1);
  expect(new URL(targetRscRequests[0]).searchParams.get('portrait')).toBeNull();

  await page.goBack();
  await expectLocation(page, EMBED_SOURCE_PATH, '?portrait=male');
  await expect(page.getByRole('dialog', { name: EMBED_SOURCE_NAME, exact: true })).toBeVisible();
});

test('Gallery modal keeps background state across target routes and history', async ({ page }) => {
  // The history chain spans multiple cold modal routes.
  test.setTimeout(90_000);
  const requestedUrls: string[] = [];
  page.on('request', (pageRequest) => {
    requestedUrls.push(pageRequest.url());
  });

  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });

  await page.getByRole('button', { name: wikiGallery('searchCharacters') }).click();
  const search = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  const card = page.getByTestId(`character-card-${TARGET_NAME}`);

  await expect(search).toHaveValue(TARGET_NAME);
  await expect(card).toBeVisible();

  await card.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) }).click();

  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);
  await expect(search).toHaveValue(TARGET_NAME);
  await expect.poll(() => requestedModalRoute(
    requestedUrls,
    `/v51/characters/${TARGET_NAME}`,
  )).toBe(true);

  await characterDialog.getByRole('button', { name: wikiModal('detailVersion') }).click();
  await page.getByRole('menuitem', { name: wikiVersionSelect('history') }).click();
  await page.getByRole('menuitemradio', { name: '4.9' }).click();

  const v49CharacterDialog = await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
  await expandModalDetails(v49CharacterDialog);
  await expect(v49CharacterDialog
    .getByRole('button', { name: wikiModal('detailVersion') })).toHaveText('4.9');
  await expect(search).toHaveValue(TARGET_NAME);
  await expect.poll(() => requestedModalRoute(
    requestedUrls,
    `/v49/characters/${TARGET_NAME}`,
  )).toBe(true);

  await v49CharacterDialog
    .getByRole('link', { name: '境界' })
    .click();

  const loreDialog = await expectModalRouteReady(page, '境界', V49_LORE_PATH);
  await expect(search).toHaveValue(TARGET_NAME);
  await expect.poll(() => requestedModalRoute(
    requestedUrls,
    '/v49/lore/境界体系/10-境界',
  )).toBe(true);

  await expectLoreBodyScrolls(page, loreDialog);

  await loreDialog.getByRole('link', { name: '炼气期', exact: true }).click();
  const cultivationDialog = await expectModalRouteReady(
    page,
    '炼气期',
    V49_CULTIVATION_LORE_PATH,
  );
  await cultivationDialog.getByRole('button', { name: wikiModal('returnToPreviousItem'), exact: true }).click();
  const restoredLoreDialog = await expectModalRouteReady(page, '境界', V49_LORE_PATH);

  await restoredLoreDialog
    .getByRole('button', { name: modal('closeDetails') })
    .click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectLocation(page, '/v51', `?q=${TARGET_NAME_SEGMENT}`);
  await expect(search).toHaveValue(TARGET_NAME);

  await card.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) }).click();
  await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectLocation(page, '/v51', `?q=${TARGET_NAME_SEGMENT}`);
});

test('switching Gallery versions clears the filter and opens the new version’s result', async ({ page }) => {
  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });
  const search = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(search).toHaveValue(TARGET_NAME);
  await page.getByRole('button', { name: wikiGalleryState('version'), exact: true }).click();
  await page.getByRole('menuitem', { name: wikiVersionSelect('history') }).click();
  await page.getByRole('menuitemradio', { name: '4.9', exact: true }).click();
  await expectLocation(page, '/v49');
  await expect(search).toHaveValue('');
  await search.fill(TARGET_NAME);
  // Click the filtered result, not a card the search is about to replace.
  await expectLocation(page, '/v49', `?q=${TARGET_NAME_SEGMENT}`);
  await page.getByRole('link').and(page.locator(`[href="${V49_CHARACTER_PATH}"]`)).click();
  await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
});

test('a direct character URL opens its detail page', async ({ page }) => {
  await page.goto(V51_CHARACTER_PATH, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('main', { name: `${TARGET_NAME} detail page` })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('hidden modal routes reject direct document requests', async ({ request }) => {
  const oldHiddenRoute = await request.get(
    `/v49/modal/v51/characters/${TARGET_NAME_SEGMENT}`,
    { maxRedirects: 0 },
  );
  const currentHiddenRoute = await request.get(
    `/modal/v51/characters/${TARGET_NAME_SEGMENT}`,
    { maxRedirects: 0 },
  );
  expect(oldHiddenRoute.status()).toBe(404);
  expect(currentHiddenRoute.status()).toBe(404);
});

test('rapid double close returns to the Gallery background route once', async ({ page }) => {
  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: wikiGallery('searchCharacters') }).click();
  const search = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  await search.fill(TARGET_NAME);

  const card = page.getByTestId(`character-card-${TARGET_NAME}`);
  await expect(card).toBeVisible();
  await card.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) }).click();
  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);

  // A second close while the first close transition still keeps the modal
  // mounted must not navigate a second time past the Gallery background.
  await characterDialog.getByRole('button', { name: modal('closeDetails') }).dblclick();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectLocation(page, '/v51', `?q=${TARGET_NAME_SEGMENT}`);
});

test('linked modal history restores modal layers in both directions', async ({ page }) => {
  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: wikiGallery('searchCharacters') }).click();
  await page.getByTestId(`character-card-${TARGET_NAME}`)
    .getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) })
    .click();

  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);
  await characterDialog.getByRole('button', { name: wikiModal('detailVersion') }).click();
  await page.getByRole('menuitem', { name: wikiVersionSelect('history') }).click();
  await page.getByRole('menuitemradio', { name: '4.9' }).click();

  const v49CharacterDialog = await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
  await expandModalDetails(v49CharacterDialog);
  await page.getByRole('dialog', { name: TARGET_NAME, exact: true })
    .getByRole('link', { name: '境界' })
    .click();
  await expectModalRouteReady(page, '境界', V49_LORE_PATH);

  await page.goBack();
  const restoredCharacterDialog = await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
  await page.goForward();
  const forwardLoreDialog = await expectModalRouteReady(page, '境界', V49_LORE_PATH);
  await expect(page.getByRole('searchbox', { name: wikiGallery('searchCharacters') })).toHaveValue(TARGET_NAME);
  await forwardLoreDialog.getByRole('button', { name: modal('closeDetails') }).click();
  await expectLocation(page, '/v51', `?q=${TARGET_NAME_SEGMENT}`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
  await expandModalDetails(restoredCharacterDialog);
  await expect(page.getByRole('main', { name: `${TARGET_NAME} detail page` })).toHaveCount(0);

  await page.getByRole('dialog', { name: TARGET_NAME, exact: true })
    .getByRole('link', { name: '境界' })
    .click();
  const reopenedLoreDialog = await expectModalRouteReady(page, '境界', V49_LORE_PATH);
  await reopenedLoreDialog.getByRole('button', { name: wikiModal('returnToPreviousItem'), exact: true }).click();

  await expectModalRouteReady(page, TARGET_NAME, V49_CHARACTER_PATH);
  await expect(page.getByRole('main', { name: `${TARGET_NAME} detail page` })).toHaveCount(0);
});

test('Gallery modal keeps an explicit portrait when changing versions', async ({ page }) => {
  const name = '韩立';
  const characterPath = `/characters/${encodeURIComponent(name)}`;
  await page.goto(`/v53?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: name }), exact: true }).click();
  const dialog = await expectModalRouteReady(page, name, `/v53${characterPath}`);

  const femalePortrait = dialog.getByRole('switch', { name: wikiCharacterPage('useFemalePortrait') });
  await femalePortrait.click();
  await expect(femalePortrait).toBeChecked();
  await expectLocation(page, `/v53${characterPath}`, '?portrait=female');

  await dialog.getByRole('button', { name: wikiModal('detailVersion') }).click();
  await page.getByRole('menuitem', { name: wikiVersionSelect('history') }).click();
  await page.getByRole('menuitemradio', { name: '5.2', exact: true }).click();

  await expectLocation(page, `/v52${characterPath}`, '?portrait=female');
  await expect(femalePortrait).toBeChecked();
});

test('linked modal navigation retains the current modal until the target is ready', async ({ page }) => {
  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: wikiGallery('searchCharacters') }).click();
  await page.getByTestId(`character-card-${TARGET_NAME}`)
    .getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) })
    .click();

  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);
  await expandModalDetails(characterDialog);
  let releaseTargetResponse = () => {};
  const targetResponseGate = new Promise<void>((resolve) => {
    releaseTargetResponse = resolve;
  });
  let targetRequestStarted = false;

  await page.route('**/modal/v51/lore/**', async (route) => {
    const url = new URL(route.request().url());
    if (decodeURIComponent(url.pathname) !== '/modal/v51/lore/境界体系/10-境界') {
      await route.continue();
      return;
    }

    targetRequestStarted = true;
    await targetResponseGate;
    await route.continue();
  });

  try {
    await characterDialog.getByRole('link', { name: '境界', exact: true }).tap();
    await expect.poll(() => targetRequestStarted).toBe(true);

    await expect(characterDialog).toBeVisible();
    await expect(page.locator('[role="dialog"][aria-busy="true"]')).toHaveCount(0);
  } finally {
    releaseTargetResponse();
  }

  await expectModalRouteReady(page, '境界', V51_LORE_PATH);
});

test('embed linked history returns to the previous modal document', async ({ page }) => {
  await page.goto(`/embed${V49_CHARACTER_PATH}`, { waitUntil: 'domcontentloaded' });
  const characterDialog = await expectModalRouteReady(
    page,
    TARGET_NAME,
    `/embed${V49_CHARACTER_PATH}`,
  );
  await expandModalDetails(characterDialog);

  await characterDialog.getByRole('link', { name: '境界' }).click();
  const loreDialog = await expectModalRouteReady(page, '境界', `/embed${V49_LORE_PATH}`);

  const [wikiPage] = await Promise.all([
    page.waitForEvent('popup'),
    loreDialog.getByRole('link', { name: wikiModal('openInWiki') }).click(),
  ]);
  await expect.poll(() => new URL(wikiPage.url()).pathname).toBe(V49_LORE_PATH);
  await wikiPage.close();

  await expectLoreBodyScrolls(page, loreDialog);

  await loreDialog.getByRole('link', { name: '炼气期', exact: true }).click();
  const cultivationDialog = await expectModalRouteReady(
    page,
    '炼气期',
    `/embed${V49_CULTIVATION_LORE_PATH}`,
  );
  await cultivationDialog.getByRole('button', { name: wikiModal('returnToPreviousItem'), exact: true }).click();
  const restoredLoreDialog = await expectModalRouteReady(
    page,
    '境界',
    `/embed${V49_LORE_PATH}`,
  );

  const closeMessage = page.evaluate(() => new Promise<unknown>((resolve) => {
    function handleMessage(event: MessageEvent<unknown>) {
      const envelope = event.data as {
        schemaVersion?: unknown;
        data?: { source?: unknown; type?: unknown };
      };
      if (
        envelope.schemaVersion === 2
        && envelope.data?.source === 'daoyuan-embed'
        && envelope.data.type === 'close'
      ) {
        window.removeEventListener('message', handleMessage);
        resolve(envelope);
      }
    }
    window.addEventListener('message', handleMessage);
  }));
  await restoredLoreDialog.getByRole('button', { name: modal('closeDetails') }).click();
  await expect(closeMessage).resolves.toMatchObject({
    schemaVersion: 2,
    data: { source: 'daoyuan-embed', type: 'close' },
  });

  await page.goBack();

  await expectModalRouteReady(page, TARGET_NAME, `/embed${V49_CHARACTER_PATH}`);
  await expect(page.getByRole('main', { name: `${TARGET_NAME} detail page` })).toHaveCount(0);
});

test('opening linked Lore keeps the full reading width beside its back control', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const entry = page.getByRole('dialog', { name: '修炼突破判定', exact: true });
  const paragraph = entry.getByRole('paragraph').filter({ hasText: '正在尝试突破' });
  const keyword = entry.getByRole('listitem').filter({ hasText: /^突破$/u });

  await page.goto('/embed/v55/lore/其它底层机制/223-修炼突破判定');
  const directParagraph = (await paragraph.boundingBox())!;
  const directKeyword = (await keyword.boundingBox())!;

  await page.goto('/embed/v55/lore/宗门体系/36-玄天界关键人物');
  await page.getByRole('link', { name: '闭关', exact: true }).click();
  await expect(entry.getByRole('button', { name: wikiModal('returnToPreviousItem'), exact: true })).toBeVisible();

  const linkedParagraph = (await paragraph.boundingBox())!;
  expect(linkedParagraph.x).toBeCloseTo(directParagraph.x, 0);
  expect(linkedParagraph.width).toBeCloseTo(directParagraph.width, 0);
  expect((await keyword.boundingBox())!.x).toBeCloseTo(directKeyword.x, 0);
});

test('an upright tablet keeps the embed title whole and its version clear of the controls', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(EMBED_SOURCE_PATH);
  const dialog = page.getByRole('dialog', { name: EMBED_SOURCE_NAME, exact: true });
  const title = dialog.getByRole('heading', { name: EMBED_SOURCE_NAME, exact: true });
  await expect(title).toBeVisible();
  const clipped = await title.evaluate((heading) => heading.scrollWidth - heading.clientWidth);
  expect(clipped, 'the whole name shows').toBeLessThanOrEqual(0);

  const version = (await dialog.getByRole('button', { name: wikiModal('detailVersion'), exact: true }).boundingBox())!;
  for (const control of [
    dialog.getByRole('link', { name: wikiModal('openInWiki'), exact: true }),
    dialog.getByRole('button', { name: wikiModal('share'), exact: true }),
  ]) {
    const box = (await control.boundingBox())!;
    const overlaps = box.x < version.x + version.width && version.x < box.x + box.width
      && box.y < version.y + version.height && version.y < box.y + box.height;
    expect(overlaps, 'the version menu stays clear of the header controls').toBe(false);
  }
});

test('desktop lore route and embed surfaces keep body scrolling actionable', async ({ page }) => {
  await page.goto(BACKGROUND_PATH, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: wikiGallery('searchCharacters') }).click();
  await page.getByTestId(`character-card-${TARGET_NAME}`)
    .getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) })
    .click();

  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V51_CHARACTER_PATH);
  await expandModalDetails(characterDialog);
  await characterDialog.getByRole('link', { name: '境界', exact: true }).click();
  const routeLoreDialog = await expectModalRouteReady(page, '境界', V51_LORE_PATH);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectLoreBodyScrolls(page, routeLoreDialog);

  await page.goto(`/embed${V51_LORE_PATH}`, { waitUntil: 'domcontentloaded' });
  const embedLoreDialog = await expectModalRouteReady(page, '境界', `/embed${V51_LORE_PATH}`);
  await expectLoreBodyScrolls(page, embedLoreDialog);
});

test('changelog linked history returns to the previous modal layer', async ({ page }) => {
  test.setTimeout(60_000);
  const characterLink = await changelogUpdateLink(page, TARGET_NAME);
  await characterLink.click();

  const characterDialog = await expectModalRouteReady(page, TARGET_NAME, V50_CHARACTER_PATH);
  await expandModalDetails(characterDialog);
  await characterDialog.getByRole('link', { name: '境界' }).click();
  await expectModalRouteReady(page, '境界', V50_LORE_PATH);
  await page.goBack();

  await expectModalRouteReady(page, TARGET_NAME, V50_CHARACTER_PATH);
  await expect(page.getByRole('main', { name: `${TARGET_NAME} detail page` })).toHaveCount(0);
});

// A board lists characters only when the Wiki reads a seeded applause store.
test('rankings character links open in the shared route modal', { tag: '@applause-board' }, async ({ page }) => {
  const latestWeekId = getPreviousBeijingWeekId(new Date());
  await page.goto(`/applause/rankings/weekly/${latestWeekId}`, { waitUntil: 'domcontentloaded' });

  const characterLink = page.locator('a[href*="/characters/"]').first();
  await expect(characterLink).toBeVisible();
  const href = await characterLink.getAttribute('href');
  expect(href).toMatch(/^\/v\d+\/characters\//);

  const pathname = new URL(href!, 'https://wiki.invalid').pathname;
  const characterName = decodeURIComponent(pathname.split('/').at(-1)!);
  await characterLink.click();

  await expectModalRouteReady(page, characterName, pathname);
});

test('direct shares compose a Gallery background with the shared route modal', async ({ page }) => {
  await page.goto(
    `/share?name=${TARGET_NAME_SEGMENT}&version=v49&message=route-modal`,
  );

  await expect(page.locator('[data-testid^="character-card-"]').first()).toBeVisible();
  await expect(page.getByRole('dialog', { name: TARGET_NAME, exact: true })).toBeVisible();
  await expectLocation(
    page,
    '/share',
    `?name=${TARGET_NAME_SEGMENT}&version=v49&message=route-modal`,
  );
});
