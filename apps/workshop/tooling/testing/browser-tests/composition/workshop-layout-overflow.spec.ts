import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';
import {
  bounds as box,
  expectAbove,
  expectAligned,
  expectContained,
  expectContainedHorizontally,
  expectNoOverflow,
  expectNoPageOverflow as expectNoPageScroll,
  type Box,
} from '@daoyuan/config/testing/browser-geometry';
import { readTextContrast } from '@daoyuan/config/testing/text-contrast';
import { translate, type Locale, type LocalizedMessages, type MessageParameters } from '@daoyuan/i18n/core';
import { registryMessages } from '@daoyuan/registry/messages';
import { reviewDependencyFixtures, reviewLinkSummary } from '@daoyuan/review/testing/layout-fixtures';
import {
  reviewClientMessages,
  reviewDataMessages,
  reviewDisplayMessages,
  reviewMessages,
} from '@daoyuan/review/testing/messages';
import { scriptReviewMessages } from '@daoyuan/script-review/testing/messages';
import { diagnosticsMessages, uiMessages } from '@daoyuan/ui/messages';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startStaticReactSpa({
    directory: new URL('../../browser-fixtures/workshop-layout/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    // Measure against the compiled Tailwind output so preflight and utilities match the app.
    compiledStyles: await compileFixtureStyles(new URL('../../../../src/app/globals.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

function catalog<Key extends string>(messages: LocalizedMessages<Key>, locale: Locale = 'en') {
  return (key: Key, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
}
const review = catalog(reviewMessages);
const client = catalog(reviewClientMessages);
const data = catalog(reviewDataMessages);
const display = catalog(reviewDisplayMessages);
const registry = catalog(registryMessages);
const ui = catalog(uiMessages);
const script = catalog(scriptReviewMessages);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** Matches a name that starts with `text`. */
const startingWith = (text: string) => new RegExp(`^${escape(text)}`, 'u');
/** A parameter placeholder: `lead` keeps a message's fixed words before it, such as "Code review comments (". */
const slot = '\0';
const lead = (message: string) => message.split(slot)[0]!;

// Fixture data the pages render: the long publication work, the scripts' names and the feedback targets.
const longPackageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79';
const longWorkTitle = '青云宗扩展：山门、剑冢与门下弟子全集合订版（含灵脉同步与宗门签到）';
const longEntryNames = ['势力背景', 'ACharacterNameWithoutAnySpaces'.repeat(3)];
const badgeScript = 'Round badge';
const syncScript = 'Chat sync';
const commentTitle = 'Dynamic code evaluation';
const feedback = {
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a11',
  assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a12',
  stylePath: 'assets/theme.css',
  relationId: 'dlc:daoyuan.core',
};

const workspaceName = client('reviewworkspace.reviewWorkspace');
const approveName = client('reviewdecisionform.approveAndPublish');
const rejectName = client('reviewdecisionform.rejectAndRequestRevisions');
const reasonName = client('reviewdecisionform.overallRejectionReason');

async function open(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${fixture.origin}${path}`);
}

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page): Promise<Box> {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

function workspaceTrigger(page: Page, locale: Locale = 'en') {
  return page.getByRole('button', {
    name: translate(reviewClientMessages, locale, 'reviewworkspace.reviewWorkspace'),
    exact: true,
  });
}

function workspace(page: Page) {
  return page.getByRole('dialog', { name: workspaceName, exact: true });
}

function closeWorkspace(drawer: Locator) {
  return drawer.getByRole('button', { name: client('reviewworkspace.closeReviewWorkspace'), exact: true });
}

function scriptSource(drawer: Locator, scriptName: string) {
  return drawer.getByRole('region', {
    name: new RegExp(`^${escape(scriptName)} .* · ${escape(script('view.original'))}$`, 'u'),
  });
}

function codeSnippet(region: Locator) {
  return region.getByRole('group', { name: script('comment.snippet'), exact: true });
}

/** The identifier printed after a hero label, found by the label rather than by its value. */
function heroIdentifier(page: Page, label: string) {
  return page.getByRole('paragraph')
    .filter({ has: page.getByText(label, { exact: true }) })
    .getByRole('code');
}

/** Opens the approval confirmation and checks it fits; Escape closes it again. */
async function expectApprovalConfirmationFits(page: Page, drawer: Locator) {
  await drawer.getByRole('button', { name: approveName, exact: true }).click();
  const confirmation = page.getByRole('dialog', {
    name: client('reviewdecisionconfirmationpolicy.approveAndStartPublication'),
    exact: true,
  });
  await expect(confirmation).toBeVisible();
  await expectNoOverflow(confirmation);
  for (const paragraph of await confirmation.getByRole('paragraph').all()) await expectNoOverflow(paragraph);
  await expect(confirmation.getByRole('button', {
    name: client('reviewdecisionconfirmationpolicy.confirmApprovalAndPublication'),
    exact: true,
  })).toBeInViewport({ ratio: 1 });
  for (const action of await confirmation.getByRole('button').all()) await expect(action).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
}

// On phones the English badges wrap, while the shorter Chinese badges share a row with the ID.
for (const { width, locale } of [
  { width: 320, locale: 'en' },
  { width: 320, locale: 'zh' },
  { width: 1280, locale: 'zh' },
] as const) {
  test(`review entry names take priority over long identifiers at ${width}px in ${locale}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, `/review-feedback?long-entries&locale=${locale}`);
    const entries = page.getByRole('region', {
      name: translate(reviewDataMessages, locale, 'reviewentriessectiondata.entry'),
      exact: true,
    });
    // A name that fits shows whole; the unbroken one truncates instead of widening its row.
    await expectNoOverflow(entries.getByText(longEntryNames[0]!, { exact: true }));
    for (const name of longEntryNames) {
      const row = entries.getByRole('button').filter({ hasText: name });
      await expectNoOverflow(row);
      const label = row.getByText(name, { exact: true });
      const id = row.getByTitle(/^entry_/u);
      for (const text of [label, id]) {
        await expect(text).toBeVisible();
        const lineHeight = await text.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
        expect((await box(text)).height, 'stays on one line').toBeLessThanOrEqual(lineHeight + 1);
      }
      expect(await id.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(width === 320);
    }
    await expectNoPageScroll(page);
  });
}

// Phones show stacked rows that open the record; wider screens show the table row.
for (const { width, layout } of [{ width: 320, layout: 'list' }, { width: 1280, layout: 'table' }] as const) {
  test(`publication tasks keep long work titles inside their row at ${width}px`, async ({ page }) => {
    await open(page, width, '/publications');
    const name = review('publicationoperations.publicationTasks');
    const tasks = page.getByRole('region', { name, exact: true });
    const title = tasks.getByText(longWorkTitle, { exact: true }).filter({ visible: true });
    await expect(title).toHaveCount(1);
    const row = layout === 'list'
      ? tasks.getByRole('list', { name, exact: true }).getByRole('listitem').first()
      : tasks.getByRole('row').filter({ hasText: longWorkTitle });
    const badge = row.getByText(display('statuspresentation.publishing'), { exact: true });

    await expectContainedHorizontally(title, row);
    await expectContainedHorizontally(badge, row);
    await expect(tasks.getByText(longPackageId, { exact: false })).toHaveCount(0);
    await expectNoPageScroll(page);
  });
}

const diffRegion = (page: Page) => page.getByRole('region', { name: data('reviewdiffdata.versionDiff'), exact: true });

async function openDiff(page: Page) {
  const region = diffRegion(page);
  await region.getByRole('button', { name: data('reviewdiffdata.viewCompleteDiff'), exact: true }).click();
  return region;
}

for (const width of [320, 1280]) {
  test(`every part of the version diff stays inside its section at ${width}px`, async ({ page }) => {
    await open(page, width, '/review-submission');
    const region = await openDiff(page);
    const panel = region.getByRole('tabpanel');
    for (const tab of await region.getByRole('tab').all()) {
      await expect(tab).toBeInViewport({ ratio: 1 });
      await tab.click();
      await expect(panel.getByRole('listitem')).not.toHaveCount(0);
      await expectContainedHorizontally(panel, region);
      await expectNoOverflow(panel);
      await expectNoPageScroll(page);
    }
  });
}

test('a wide page shows the open entry beside the list', async ({ page }) => {
  await open(page, 1280, '/review-submission');
  const region = await openDiff(page);
  const entry = region.getByRole('button', { name: /剑冢/u });
  await entry.click();
  const title = region.getByRole('heading', { level: 3, name: '剑冢' });
  await expect(title).toBeVisible();
  await expect(entry).toBeVisible();
  expect((await box(title)).x).toBeGreaterThan((await box(entry)).x + (await box(entry)).width);
});

test('a phone shows the entry list or the open entry, and moves focus with it', async ({ page }) => {
  await open(page, 390, '/review-submission');
  const region = await openDiff(page);
  const entry = region.getByRole('button', { name: /剑冢/u });
  const title = region.getByRole('heading', { level: 3, name: '剑冢' });
  await expect(title).toBeHidden();
  await entry.click();
  await expect(title).toBeVisible();
  await expect(entry).toBeHidden();

  await region.getByRole('button', { name: client('reviewdiffcompact.entryChanges'), exact: true }).click();
  await expect(entry).toBeFocused();
  await expect(title).toBeHidden();
});

for (const { width, header } of [{ width: 390, header: 'top bar' }, { width: 1280, header: 'page' }] as const) {
  for (const [path, title, sections] of [
    ['/review-desk', data('reviewqueuedatapage.reviewQueue'), [
      { role: 'navigation', name: review('desktabs.reviewDesk') },
      { role: 'group', name: review('reviewqueue.type') },
      { role: 'group', name: review('reviewqueue.triage') },
    ]],
    ['/works', 'Works', [{ role: 'search', name: 'Works search' }]],
  ] as const) {
    test(`${title} content keeps one gap between sections from the header at ${width}px`, async ({ page }) => {
      await open(page, width, path);
      const main = page.getByRole('main');
      const heading = main.getByRole('heading', { level: 1, name: title, exact: true });
      let reference: number;
      if (header === 'page') {
        await expect(heading).toBeVisible();
        reference = await heading.locator('xpath=ancestor::header[1]')
          .evaluate((element) => element.getBoundingClientRect().bottom);
      } else {
        await expect(heading).toBeHidden();
        reference = await main.evaluate((element) => element.getBoundingClientRect().top
          + parseFloat(getComputedStyle(element).paddingTop));
      }
      const stackGap = await main.evaluate((element) => parseFloat(getComputedStyle(element.firstElementChild!).rowGap));
      for (const { role, name } of sections) {
        const locator = main.getByRole(role, { name, exact: true });
        // Phones carry the desk's tabs and type filter in the top bar's menu.
        if (header === 'top bar' && name !== review('reviewqueue.triage') && path === '/review-desk') {
          await expect(locator).toBeHidden();
          continue;
        }
        const section = await box(locator);
        expect(section.y - reference, name).toBeLessThanOrEqual(stackGap + 1);
        // The type filter shares the tabs' row on a wide page.
        reference = Math.max(reference, section.y + section.height);
      }
      await expectNoPageScroll(page);
    });
  }
}

// The loaded phone list hides its search, which the top bar carries, and keeps its filters in one row clipped at the
// screen edges; its loading skeleton draws the same toolbar.
test('the list loading skeleton stays within a phone screen', async ({ page }) => {
  await open(page, 360, '/works-loading');
  const loading = page.getByRole('status', { name: 'Loading works', exact: true });
  await expect(loading).toBeVisible();
  await expectContainedHorizontally(loading, await viewport(page));
  await expectNoPageScroll(page);
});

test('review desk tabs fit without scrollbars on desktop', async ({ page }) => {
  await open(page, 1280, '/review-desk?locale=zh');
  const name = translate(reviewMessages, 'zh', 'desktabs.reviewDesk');
  await expectNoOverflow(page.getByRole('navigation', { name, exact: true }));
});

test('the review desk type filter ends the tab row on desktop', async ({ page }) => {
  await open(page, 1280, '/review-desk');
  const tabs = await box(page.getByRole('navigation', { name: review('desktabs.reviewDesk'), exact: true }));
  const filter = await box(page.getByRole('group', { name: review('reviewqueue.type'), exact: true }));
  const triage = await box(page.getByRole('group', { name: review('reviewqueue.triage'), exact: true }));
  expect(filter.x).toBeGreaterThanOrEqual(tabs.x + tabs.width);
  expect(filter.y).toBeGreaterThanOrEqual(tabs.y);
  expect(filter.y + filter.height).toBeLessThanOrEqual(tabs.y + tabs.height);
  expectAligned(filter, triage, 'right');
});

test('a phone keeps the review desk tabs and type filter in the top bar menu', async ({ page }) => {
  await open(page, 390, '/review-desk');
  const desk = review('desktabs.reviewDesk');
  await expect(page.getByRole('navigation', { name: desk, exact: true })).toBeHidden();
  await expect(page.getByRole('group', { name: review('reviewqueue.type'), exact: true })).toBeHidden();
  const bar = page.getByRole('banner');
  // The bar says which list the page shows.
  await expect(bar.getByText(review('desktabs.waiting'), { exact: true })).toBeVisible();

  await bar.getByRole('button', { name: 'Administration navigation and settings', exact: true }).click();
  const menu = page.getByRole('menu');
  for (const name of [
    `${review('desktabs.waiting')} 0`,
    `${review('desktabs.publishing')} ${review('desktabs.failedCount', { count: '1' })}`,
    `${review('desktabs.decided')} ${review('desktabs.lastThirtyDays')}`,
    review('reviewqueue.all'),
    review('typelabels.communityMod'),
    review('typelabels.officialDlc'),
  ]) await expect(menu.getByRole('menuitem', { name, exact: true })).toBeVisible();
  await expectNoPageScroll(page);
});

test('review type filter options respond across the whole track', async ({ page }) => {
  await open(page, 1280, '/review-desk');
  const filters = page.getByRole('group', { name: review('reviewqueue.type'), exact: true });
  const track = await box(filters);
  const links = [review('reviewqueue.all'), review('typelabels.communityMod'), review('typelabels.officialDlc')]
    .map((name) => filters.getByRole('link', { name, exact: true }));
  const boxes = await Promise.all(links.map((link) => box(link)));
  const hits = (link: Locator, x: number, y: number) => link.evaluate(
    (element, point) => element.contains(document.elementFromPoint(point.x, point.y)),
    { x, y },
  );
  for (const [index, option] of boxes.entries()) {
    // Just inside the track's border, beyond the option's own pill.
    const centerX = option.x + option.width / 2;
    expect(await hits(links[index]!, centerX, track.y + 1.5)).toBe(true);
    expect(await hits(links[index]!, centerX, track.y + track.height - 1.5)).toBe(true);
    const next = boxes[index + 1];
    if (next) {
      const midpoint = (option.x + option.width + next.x) / 2;
      const centerY = option.y + option.height / 2;
      expect(await hits(links[index]!, midpoint, centerY)
        || await hits(links[index + 1]!, midpoint, centerY)).toBe(true);
    }
  }
  expect(await hits(links[0]!, track.x + 1.5, track.y + track.height / 2)).toBe(true);
  expect(await hits(links.at(-1)!, track.x + track.width - 1.5, track.y + track.height / 2)).toBe(true);
  await expectNoPageScroll(page);

  const community = boxes[1]!;
  await page.mouse.click(community.x + community.width / 2, track.y + 1.5);
  await expect.poll(() => new URL(page.url()).searchParams.get('packageType')).toBe('mod');
});

test('review portraits stay closely spaced and scroll', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1280, '/review-submission?large-gallery');
  const assets = page.getByRole('region', { name: data('reviewassetssectiondata.imageAsset'), exact: true });
  const first = assets.getByRole('button', { name: 'Snow 1', exact: true });
  const second = assets.getByRole('button', { name: 'Snow 2', exact: true });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();

  await expect.poll(async () => {
    const firstBox = await box(first);
    const secondBox = await box(second);
    return (secondBox.x - firstBox.x - firstBox.width) / firstBox.width;
  }).toBeLessThan(0.3);
  const firstBox = await box(first);
  const secondBox = await box(second);
  expect(secondBox.x).toBeGreaterThan(firstBox.x + firstBox.width);

  await assets.getByRole('button', { name: registry('scroll_images_forward'), exact: true }).click();
  await expect(first).not.toBeInViewport();
});

test('review hero keeps its badges level and its identifiers in aligned columns', async ({ page }) => {
  await open(page, 1280, '/review-submission');
  const badges = [
    page.getByText(registry('community_mod_long'), { exact: true }),
    page.getByText(/^v\d+\.\d+\.\d+$/u),
    page.getByText(display('reviewhero.awaitingReview'), { exact: true }),
  ];
  for (const badge of badges) {
    await expect(badge).toBeVisible();
    await expectNoOverflow(badge);
  }
  const [typeBox, ...otherBoxes] = await Promise.all(badges.map((badge) => box(badge)));
  for (const other of otherBoxes) {
    expect(Math.abs(other.height - typeBox!.height), 'badges share a height').toBeLessThanOrEqual(0.5);
    expectAligned(other, typeBox!, 'centerY');
  }
  const validationBadge = page.getByRole('region', { name: data('reviewvalidationdata.validationReport'), exact: true })
    .getByText(data('reviewvalidationdata.passed'), { exact: true });
  expect((await box(validationBadge)).height, 'section badges are compact').toBeLessThan(typeBox!.height);

  const packageLabel = await box(page.getByText(display('reviewhero.packageIdentifier'), { exact: true }));
  const submissionLabel = await box(page.getByText(display('reviewhero.submissionId'), { exact: true }));
  expectAligned(packageLabel, submissionLabel, 'left');
  const packageIdentifier = heroIdentifier(page, display('reviewhero.packageIdentifier'));
  await expect(packageIdentifier).toHaveText('z');
  const packageValue = await box(packageIdentifier);
  const submissionValue = await box(heroIdentifier(page, display('reviewhero.submissionId')));
  expectAligned(packageValue, submissionValue, 'left');
  expectAbove(packageValue, submissionValue);
  expectAbove(submissionValue, await box(page.getByText(display('reviewhero.owner'))));
});

// A summary written as one long link breaks inside the hero instead of running past it.
for (const width of [360, 1280]) {
  test(`review hero keeps a long link summary whole at ${width}px`, async ({ page }) => {
    await open(page, width, '/review-submission?long-values');
    const summary = page.getByText(reviewLinkSummary, { exact: true });
    await expect(summary).toBeVisible();
    await expectNoOverflow(summary);
    await expectContained(summary, summary.locator('xpath=ancestor::header[1]'));
    await expect(workspaceTrigger(page)).toBeVisible();
    await expectNoPageScroll(page);
  });
}

// A short range sits beside its target; one too long for the row wraps below it. Neither value is squeezed or cut.
for (const width of [390, 1280]) {
  for (const { range, path, placement } of [
    { range: 'short', path: '/review-submission', placement: 'beside' },
    { range: 'long', path: '/review-submission?long-values', placement: 'below' },
  ] as const) {
    test(`review relations keep the target and its ${range} range readable at ${width}px`, async ({ page }) => {
      const dependency = reviewDependencyFixtures[range];
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, width, path);
      await workspaceTrigger(page).click();
      const relations = workspace(page).getByRole('region', {
        name: display('relationspanel.dependenciesAndConflicts'),
        exact: true,
      });
      const target = relations.getByRole('term');
      const version = relations.getByRole('definition');
      await expect(target.getByRole('code')).toHaveText(dependency.targetId);
      if (range === 'short') await expect(target.getByText(display('relationspanel.historicalCardComponent'))).toBeVisible();
      await expect(version).toHaveText(dependency.range);
      // A description list groups each term with its definition; that group is the row.
      const row = target.locator('xpath=parent::div');
      for (const value of [target, version]) {
        expect((await box(value)).width, 'value keeps its width').toBeGreaterThan(0);
        await expectContained(value, row);
        await expectNoOverflow(value);
      }
      const [targetBox, versionBox] = [await box(target), await box(version)];
      if (placement === 'beside') {
        expect(versionBox.x, 'range follows the target').toBeGreaterThanOrEqual(targetBox.x + targetBox.width);
        expect(versionBox.y, 'range shares the target line').toBeLessThan(targetBox.y + targetBox.height);
      } else {
        expectAbove(targetBox, versionBox);
      }
      await expectNoPageScroll(page);
    });
  }
}

test('review submission leads with checks and changes at the full content width', async ({ page }) => {
  await open(page, 1280, '/review-submission');
  const section = (name: string) => page.getByRole('region', { name, exact: true });
  const readme = section(data('reviewreadmesectiondata.releaseDescriptionReadme'));
  const report = section(data('reviewvalidationdata.validationReport'));
  expectAbove(await box(report), await box(diffRegion(page)));
  expectAbove(await box(diffRegion(page)), await box(readme));
  for (const part of [report, diffRegion(page)]) {
    expectAligned(await box(part), await box(readme), 'left');
    expectAligned(await box(part), await box(readme), 'right');
  }
  await expectNoPageScroll(page);

  // The workspace button belongs to the page head and covers no content.
  expectAbove(await box(workspaceTrigger(page)), await box(report));
  expectAligned(await box(workspaceTrigger(page)), await box(report), 'right');
});

test('the review workspace keeps its sections and a rejection draft across reopening', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1280, '/review-submission');
  const trigger = workspaceTrigger(page);
  await trigger.click();
  const drawer = workspace(page);
  await expect(drawer).toBeVisible();
  for (const name of [
    client('reviewdecisionform.reviewDecision'),
    display('relationspanel.dependenciesAndConflicts'),
    display('resolutionevidence.resolutionEvidence'),
  ]) {
    await expect(drawer.getByRole('region', { name, exact: true })).toBeVisible();
  }
  await expect(drawer.getByRole('region', { name: display('publicationstatus.publicationStatus'), exact: true }))
    .toHaveCount(0);

  await expect(drawer.getByRole('tabpanel')).toHaveCount(1);
  await expect(drawer.getByRole('tabpanel', { name: approveName, exact: true })).toBeVisible();
  await drawer.getByRole('tab', { name: rejectName, exact: true }).click();
  await expect(drawer.getByRole('tabpanel', { name: rejectName, exact: true })).toBeVisible();
  await expect(drawer.getByRole('tabpanel', { name: approveName, exact: true })).toHaveCount(0);
  const reason = drawer.getByRole('textbox', { name: reasonName, exact: true });
  await reason.fill('Preserve this review draft');
  await closeWorkspace(drawer).click();
  await expect(drawer).toHaveCount(0);
  await trigger.click();
  await expect(reason).toHaveValue('Preserve this review draft');

  await drawer.getByRole('tab', { name: approveName, exact: true }).click();
  await expectApprovalConfirmationFits(page, drawer);
  await drawer.getByRole('tab', { name: rejectName, exact: true }).click();
  await expect(reason).toHaveValue('Preserve this review draft');
});

test('approved review shows its publication after the checks and changes', async ({ page }) => {
  await open(page, 1280, '/review-submission?state=approved');
  const publicationStatus = page.getByRole('region', { name: display('publicationstatus.publicationStatus'), exact: true });
  await expect(publicationStatus).toHaveCount(1);
  await expect(publicationStatus.getByRole('link', { name: data('reviewsubmissiondata.openSeparatePublicationRecord'), exact: true }))
    .toBeVisible();
  expectAbove(await box(diffRegion(page)), await box(publicationStatus));
  await expectNoPageScroll(page);
});

test('review failure diagnostics stay open without moving the close button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/workshop/api/review/submissions/*/decisions', (route) => route.fulfill({
    status: 503,
    json: { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' } },
  }));
  await open(page, 1280, '/review-submission');
  await workspaceTrigger(page).click();
  const drawer = workspace(page);
  await drawer.getByRole('button', { name: approveName, exact: true }).click();
  await page.getByRole('dialog', { name: client('reviewdecisionconfirmationpolicy.approveAndStartPublication'), exact: true })
    .getByRole('button', { name: client('reviewdecisionconfirmationpolicy.confirmApprovalAndPublication'), exact: true })
    .click();
  const diagnostics = drawer.getByText(diagnosticsMessages.en.diagnostics, { exact: true });
  await expect(diagnostics).toBeVisible();
  const close = closeWorkspace(drawer);
  const before = await box(close);
  await diagnostics.click();
  await expect(drawer.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toBeVisible();
  const after = await box(close);
  expectAligned(after, before, 'left');
  expectAligned(after, before, 'top');
});

test('review analysis keeps balanced columns and aligned chrome while resizing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1220, '/review-submission?scripts');
  await workspaceTrigger(page).click();
  const drawer = workspace(page);
  const risk = drawer.getByRole('region', { name: script('stage.classification'), exact: true });
  const comments = drawer.getByRole('region', { name: startingWith(lead(script('comments.heading', { count: slot }))) });

  // Exercise the minimum, fluid and maximum side-column widths, then shrink again.
  for (const width of [1220, 1440, 1920, 1220]) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await expect(async () => {
        const [left, middle, right, heading, close, sectionHeading, frame] = await Promise.all([
          box(risk), box(comments), box(drawer),
          box(drawer.getByRole('heading', { name: workspaceName, exact: true })),
          box(closeWorkspace(drawer)),
          box(drawer.getByRole('heading', { name: display('relationspanel.dependenciesAndConflicts'), exact: true })),
          viewport(page),
        ]);
        const firstGap = middle.x - left.x - left.width;
        const secondGap = right.x - middle.x - middle.width;
        expect(Math.abs(firstGap - secondGap)).toBeLessThanOrEqual(2);
        expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(2);
        expect(middle.width).toBeGreaterThan(left.width);
        expect(Math.abs(left.y - middle.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(middle.y - right.y)).toBeLessThanOrEqual(2);
        // The columns sit centred: the gap before the first matches the gap after the drawer.
        expect(Math.abs(left.x - (frame.width - right.x - right.width))).toBeLessThanOrEqual(2);
        expectAligned(heading, sectionHeading, 'left');
        expectAligned(heading, close, 'centerY');
        await expectNoPageScroll(page);
      }).toPass({ timeout: 10_000 });
    });
  }
});

for (const theme of ['default', 'dark', 'light']) {
  test(`review code retains readable syntax colors in the ${theme} theme`, async ({ page }) => {
    await open(page, 1440, '/review-submission?scripts');
    await page.evaluate((value) => {
      if (value !== 'default') document.documentElement.dataset.theme = value;
    }, theme);
    await workspaceTrigger(page).click();
    const token = codeSnippet(scriptSource(workspace(page), badgeScript)).getByText('eval', { exact: true });
    await expect(token).toBeVisible();
    const contrast = await readTextContrast(token);
    expect(contrast.ratio, `${contrast.color} on ${contrast.backgroundColor}`).toBeGreaterThanOrEqual(4.5);
  });
}

// Below the drawer's wide layout the snippet scrolls its long lines sideways instead of the page.
for (const { width, scrollsSideways } of [{ width: 320, scrollsSideways: true }, { width: 1024, scrollsSideways: false }]) {
  test(`review script source stays focusable and contained at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, '/review-submission?scripts');
    await workspaceTrigger(page).click();
    const drawer = workspace(page);
    const snippet = codeSnippet(scriptSource(drawer, badgeScript));
    await snippet.scrollIntoViewIfNeeded();
    await expect(snippet).toBeInViewport({ ratio: 0.25 });
    await snippet.focus();
    await page.keyboard.press('ArrowRight');
    await expect(snippet).toBeFocused();
    if (scrollsSideways) {
      await expect.poll(() => snippet.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    }
    await expectContainedHorizontally(snippet, await viewport(page));
    await expectNoPageScroll(page);
    await closeWorkspace(drawer).click();
    await expect(drawer).toHaveCount(0);
  });
}

for (const viewportSize of [{ width: 390, height: 844 }, { width: 1024, height: 640 }]) {
  for (const surface of ['risk', 'checks', 'comment'] as const) {
    test(`review wheel scrolls through ${surface} content at ${viewportSize.width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(viewportSize);
      await page.goto(`${fixture.origin}/review-submission?scripts`);
      await workspaceTrigger(page).click();
      const drawer = workspace(page);
      const target = surface === 'risk'
        ? drawer.getByRole('region', { name: script('stage.classification'), exact: true }).getByRole('rowheader').first()
        : surface === 'checks'
          ? drawer.getByRole('region', { name: script('checks.heading'), exact: true })
            .getByText(script('stage.precheck'), { exact: true })
          : drawer.getByRole('article', { name: commentTitle, exact: true });
      await target.hover();
      await expect(target).toBeInViewport({ ratio: 0.5 });
      const before = await box(target);
      const pageScroll = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 240);
      await expect.poll(async () => (await box(target)).y).toBeLessThan(before.y);
      const after = await box(target);
      await page.mouse.wheel(0, -240);
      await expect.poll(async () => (await box(target)).y).toBeGreaterThan(after.y);
      expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
      await expect(drawer).toBeVisible();
    });
  }
}

for (const locale of ['en', 'zh'] as const) {
  test(`wide review keeps side cards complete while comments scroll in ${locale}`, async ({ page }) => {
    const localScript = catalog(scriptReviewMessages, locale);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1220, `/review-submission?scripts&long-comments&locale=${locale}`);
    await workspaceTrigger(page, locale).click();
    const drawer = page.getByRole('dialog');
    const risk = drawer.getByRole('region', { name: localScript('stage.classification'), exact: true });
    const checks = drawer.getByRole('region', { name: localScript('checks.heading'), exact: true });
    // The short and tall phone-sized heights at the narrowest wide width, and a tall desktop.
    for (const viewportSize of [{ width: 1220, height: 640 }, { width: 1440, height: 900 }, { width: 1440, height: 640 }]) {
      await page.setViewportSize(viewportSize);
      const screen = await viewport(page);
      for (const section of [risk, checks]) {
        // Fractional card edges can round the intersection ratio below one.
        // Measure each edge in CSS pixels and keep the content checks below exact.
        await expect(section).toBeInViewport({ ratio: 0.999 });
        await expectContained(section, screen);
        await expectNoOverflow(section);
      }
      await expectNoOverflow(risk.getByRole('group'));
      await expectNoOverflow(checks.getByRole('list').first());
      for (const row of await risk.getByRole('row').all()) await expect(row).toBeInViewport({ ratio: 1 });
      await expect(checks.getByText(localScript('flow.saved'), { exact: true })).toBeInViewport({ ratio: 1 });
    }
    await test.step('wheel scrolling stays in the comments column', async () => {
      const target = drawer.getByRole('article', { name: commentTitle, exact: true });
      await target.hover();
      const before = await box(target);
      const sideCardsBefore = await Promise.all([box(risk), box(checks)]);
      const pageScroll = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 240);
      await expect.poll(async () => (await box(target)).y).toBeLessThan(before.y);
      for (const [index, card] of [risk, checks].entries()) expectAligned(await box(card), sideCardsBefore[index]!, 'top');
      expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
    });
    await test.step('expanded analysis details stay inside the comments column', async () => {
      const sideCardsBefore = await Promise.all([box(risk), box(checks)]);
      const comments = drawer.getByRole('region', {
        name: startingWith(lead(localScript('comments.heading', { count: slot }))),
      });
      await drawer.getByText(localScript('details.heading'), { exact: true }).click();
      const diagnostics = comments.getByRole('button', { name: localScript('details.copyDiagnostics'), exact: true });
      await diagnostics.scrollIntoViewIfNeeded();
      await expect(diagnostics).toBeInViewport({ ratio: 1 });
      await risk.getByRole('heading').hover();
      await page.mouse.wheel(0, 480);
      await diagnostics.hover();
      const before = await box(diagnostics);
      await page.mouse.wheel(0, -240);
      await expect.poll(async () => (await box(diagnostics)).y).toBeGreaterThan(before.y);
      for (const [index, card] of [risk, checks].entries()) expectAligned(await box(card), sideCardsBefore[index]!, 'top');
    });
  });
}

test('stacked analysis uses section dividers and keeps only code blocks framed while resizing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 390, '/review-submission?scripts');
  await workspaceTrigger(page).click();
  const drawer = workspace(page);
  const sections = [
    drawer.getByRole('region', { name: script('stage.classification'), exact: true }),
    drawer.getByRole('region', { name: script('checks.heading'), exact: true }),
    drawer.getByRole('region', { name: startingWith(lead(script('comments.heading', { count: slot }))) }),
  ];
  // The analysis column is a scroll region without a name; it is the code block's scroller.
  const analysis = drawer.locator('.c-review-workspace__analysis');
  const code = scriptSource(drawer, badgeScript);
  const surface = (element: Element) => {
    const style = getComputedStyle(element);
    return {
      border: [style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
        .some((width) => parseFloat(width) > 0),
      separator: parseFloat(style.borderTopWidth) > 0
        && style.borderTopStyle === 'solid' && style.borderTopColor !== 'rgba(0, 0, 0, 0)',
      shadow: style.boxShadow !== 'none',
      background: style.backgroundColor !== 'rgba(0, 0, 0, 0)',
    };
  };
  // A phone (divided analysis), a stacked tablet, the side-by-side columns, then a phone again.
  for (const { width, columns, dividedAnalysis } of [
    { width: 390, columns: false, dividedAnalysis: true },
    { width: 1024, columns: false, dividedAnalysis: false },
    { width: 1440, columns: true, dividedAnalysis: false },
    { width: 390, columns: false, dividedAnalysis: true },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [index, section] of sections.entries()) {
      await expect.poll(() => section.evaluate(surface)).toEqual({
        border: columns, separator: columns || index > 0, shadow: columns, background: columns,
      });
    }
    await expect.poll(async () => (await analysis.evaluate(surface)).separator).toBe(dividedAnalysis);
    // The code block is the one framed surface; its slot carries the frame.
    expect((await code.locator('[data-slot="code-block"]').evaluate(surface)).border).toBe(true);
    if (!columns) {
      const [sectionBounds, codeBounds] = await Promise.all([box(sections[2]!), box(code)]);
      expectAligned(sectionBounds, codeBounds, 'left');
      expectAligned(sectionBounds, codeBounds, 'right');
    }
    await expectNoPageScroll(page);
  }
});

for (const width of [390, 1440]) {
  test(`review source gaps expand and collapse with the keyboard at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, '/review-submission?scripts');
    await workspaceTrigger(page).click();
    const drawer = workspace(page);
    const sync = scriptSource(drawer, syncScript);
    const expand = sync.getByRole('button', { name: script('comment.expand', { count: 2 }), exact: true });
    await expand.focus();
    await page.keyboard.press('Enter');
    const collapse = sync.getByRole('button', { name: script('comment.collapse', { count: 2 }), exact: true });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    // The two hidden lines of the Chat sync fixture source open in place.
    await expect(codeSnippet(sync)).toContainText('// Keeps a copy of the chat.');
    await collapse.focus();
    await page.keyboard.press('Space');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(expand).toBeFocused();
    await expect(codeSnippet(sync)).not.toContainText('// Keeps a copy of the chat.');
    // A snippet that already reaches its source's end offers no gap control.
    const expandLead = lead(script('comment.expand', { count: slot }));
    const collapseLead = lead(script('comment.collapse', { count: slot }));
    await expect(scriptSource(drawer, badgeScript).getByRole('button', { name: startingWith(expandLead) })).toHaveCount(0);
    const derived = drawer.getByRole('region', {
      name: new RegExp(`^${escape(badgeScript)} .* · ${escape(lead(script('view.derived', { id: slot })))}`, 'u'),
    });
    await expect(derived).toContainText(script('comment.excerptOnly'));
    await expect(derived.getByRole('button', { name: startingWith(expandLead) })).toHaveCount(0);
    await expect(derived.getByRole('button', { name: startingWith(collapseLead) })).toHaveCount(0);
  });
}

test('the phone review workspace opens from the shell dock and stays within the viewport', async ({ page }) => {
  await open(page, 320, '/review-submission');
  await expectNoPageScroll(page);
  for (const name of [data('reviewvalidationdata.validationReport'), data('reviewdiffdata.versionDiff')]) {
    await expectNoOverflow(page.getByRole('region', { name, exact: true }));
  }

  // The page head and its button give way to the dock's action, above the tab bar and inside the screen.
  const trigger = workspaceTrigger(page);
  await expect(trigger).toHaveCount(1);
  const dock = page.getByRole('toolbar', { name: ui('pageActions'), exact: true });
  await expect(dock.getByRole('button', { name: workspaceName, exact: true })).toBeVisible();
  await expect(dock).toBeInViewport({ ratio: 1 });
  await expectContained(trigger, dock);
  expectAbove(await box(dock), await box(page.getByRole('navigation', { name: ui('tabNavigation'), exact: true })));

  await trigger.click();
  const drawer = workspace(page);
  await expect(drawer).toBeVisible();
  await expect.poll(async () => {
    const [bounds, frame] = await Promise.all([box(drawer), viewport(page)]);
    return bounds.x >= 0 && bounds.x + bounds.width <= frame.width;
  }).toBe(true);
  await expectNoPageScroll(page);
  // The decision tabs share a height even when only one label wraps.
  const [approve, reject] = await Promise.all([
    box(drawer.getByRole('tab', { name: approveName, exact: true })),
    box(drawer.getByRole('tab', { name: rejectName, exact: true })),
  ]);
  expect(Math.abs(approve.height - reject.height)).toBeLessThanOrEqual(0.5);
  await expectApprovalConfirmationFits(page, drawer);

  await drawer.getByRole('tab', { name: rejectName, exact: true }).click();
  await expect(drawer.getByRole('tabpanel')).toHaveCount(1);
  await drawer.getByRole('textbox', { name: reasonName, exact: true }).fill('Mobile review draft');
  await closeWorkspace(drawer).click();
  await expect(drawer).toHaveCount(0);
  await trigger.click();
  await expect(drawer.getByRole('textbox', { name: reasonName, exact: true })).toHaveValue('Mobile review draft');
});

for (const { locale, width, fontSize } of [
  { locale: 'zh', width: 320, fontSize: 24 },
  { locale: 'en', width: 320, fontSize: 32 },
  { locale: 'en', width: 390, fontSize: 32 },
  { locale: 'en', width: 412, fontSize: 24 },
] as const) {
  test(`the focused review decision fits at ${width}px with enlarged ${locale} text`, async ({ page }) => {
    const copy = catalog(reviewClientMessages, locale);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, `/review-submission?locale=${locale}`);
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px`; }, fontSize);
    await workspaceTrigger(page, locale).click();
    const tabs = page.getByRole('tablist', { name: copy('reviewdecisionform.reviewDecision') });
    const approve = tabs.getByRole('tab', { name: copy('reviewdecisionform.approveAndPublish') });
    const reject = tabs.getByRole('tab', { name: copy('reviewdecisionform.rejectAndRequestRevisions') });
    // Start with the first row at the bottom of the drawer.
    await approve.evaluate((tab) => tab.scrollIntoView({ block: 'end' }));
    await approve.press('End');
    await expect(reject).toBeFocused();
    await expect(reject).toHaveAttribute('aria-selected', 'true');
    const label = await reject.evaluate((tab) => {
      const range = document.createRange();
      range.selectNodeContents(tab);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x, y, width, height };
    });
    await expectContained(label, tabs);
    await expectNoOverflow(tabs);
    await expect(reject).toBeInViewport({ ratio: 0.999 });
  });
}

for (const width of [390, 1280]) {
  test(`rejected review feedback returns to interactive content at ${width}px`, async ({ page }) => {
    await page.route('**/workshop/api/review/submissions/**/assets/**/preview', (route) => route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><rect width="480" height="720" fill="slateblue"/></svg>',
    }));
    await open(page, width, '/review-feedback');
    const trigger = workspaceTrigger(page);
    const drawer = workspace(page);
    const location = (label: string) => `${display('reviewdecision.location')}: ${label}`;
    const related = (label: string) => `${display('reviewdecision.related')}: ${label}`;

    for (const { linkName, targetId, focusRole } of [
      {
        linkName: location(display('reviewlocatorlabel.entry', { value1: feedback.entryId, value2: '' })),
        targetId: `review-entry-${feedback.entryId}`,
        focusRole: 'button',
      },
      {
        linkName: related(display('reviewlocatorlabel.asset', { value1: feedback.assetId, value2: '' })),
        targetId: `review-asset-${feedback.assetId}`,
        focusRole: null,
      },
      {
        linkName: related(display('reviewlocatorlabel.styleFile', { value1: feedback.stylePath, value2: '' })),
        targetId: `review-file-${feedback.stylePath}`,
        focusRole: 'button',
      },
      { linkName: related('README'), targetId: 'review-file-README.md', focusRole: 'link' },
    ] as const) {
      await trigger.click();
      await drawer.getByRole('link', { name: linkName, exact: true }).click();
      await expect(drawer).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.hash === `#${targetId}`);
      const target = page.locator(`[id="${targetId}"]`);
      const focusTarget = focusRole ? target.getByRole(focusRole) : target;
      await expect(focusTarget).toBeFocused();
      await expect(target).toBeInViewport();
    }

    await trigger.click();
    await drawer.getByRole('link', {
      name: related(`${display('relationspanel.dependency')} · ${feedback.relationId}`),
      exact: true,
    }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(feedback.relationId, { exact: true })).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}
