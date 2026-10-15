import { test, expect, type APIRequestContext } from '@playwright/test';
import { adminNotificationCodec, deleteNotificationCommandCodec, notificationDetailsCodec } from '@daoyuan/notifications/contracts';

import { createNotificationTestAccounts } from './accounts';

const managementPath = '/workshop/admin/notifications';
const apiPath = '/workshop/api/admin/notifications';
const origin = 'http://127.0.0.1:3000';

let accounts: Awaited<ReturnType<typeof createNotificationTestAccounts>>;
const createdNotificationIds = new Set<string>();

test.beforeAll(async ({ request }) => {
  // Fail before creating Preview data if the expected development server is absent.
  const response = await request.get(managementPath);
  expect(response.headers()['x-daoyuan-zone']).toBe('workshop');
  accounts = await createNotificationTestAccounts();
});

test.afterAll(async () => {
  await accounts?.cleanup();
});

test.afterEach(async ({ request }) => {
  for (const id of createdNotificationIds) {
    await removeCreatedNotification(request, id);
    createdNotificationIds.delete(id);
  }
});

async function removeCreatedNotification(request: APIRequestContext, id: string) {
  const headers = { Cookie: `${accounts.admin.cookie.name}=${accounts.admin.cookie.value}`, Origin: origin };
  const response = await request.get(`${apiPath}/${id}`, { headers });
  if (response.status() === 404) return;
  expect(response.ok()).toBe(true);
  const current = adminNotificationCodec.decode(await response.json()).data;
  const deletion = await request.delete(`${apiPath}/${id}`, {
    headers,
    data: deleteNotificationCommandCodec.encode({ expectedContentRevision: current.contentRevision }),
  });
  expect(deletion.ok()).toBe(true);
  expect((await request.get(`${apiPath}/${id}`, { headers })).status()).toBe(404);
}

test('permission is resolved before publishing controls are shown', async ({ page, context }) => {
  await page.goto(managementPath);
  await expect(page.getByRole('button', { name: 'New notification', exact: true })).toHaveCount(0);
  const anonymous = await context.request.get(apiPath);
  expect(anonymous.status()).toBe(401);

  await context.addCookies([accounts.member.cookie]);
  await page.goto(managementPath);
  await expect(page.getByText(/do not have permission/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New notification', exact: true })).toHaveCount(0);
  expect((await context.request.get(apiPath)).status()).toBe(403);
});

test('admin previews, publishes, edits and deletes through the Wiki origin', async ({ page, context }, testInfo) => {
  await context.addCookies([accounts.admin.cookie]);
  const title = `Notification browser test ${testInfo.project.name} ${Date.now()}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(managementPath);
  await page.getByRole('button', { name: 'New notification', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Body (Markdown)', { exact: true }).fill('## Preview heading\n\nA **bold** update with a [Workshop link](/workshop).');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preview heading', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Workshop link' })).toHaveAttribute('href', '/workshop');
  await page.screenshot({ path: testInfo.outputPath('editor.png'), fullPage: true });
  const creation = page.waitForResponse((response) => response.url().endsWith(apiPath) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Publish notification', exact: true }).click();
  const created = await creation;
  expect(created.ok()).toBe(true);
  const notificationId = adminNotificationCodec.decode(await created.json()).data.id;
  createdNotificationIds.add(notificationId);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const visibleToMember = await context.request.get(`/api/notifications/${notificationId}`, {
    headers: { Cookie: `${accounts.member.cookie.name}=${accounts.member.cookie.value}` },
  });
  expect(visibleToMember.ok()).toBe(true);
  expect(notificationDetailsCodec.decode(await visibleToMember.json()).data.audience).toBe('global');

  await page.reload();
  await page.getByRole('button', { name: `Edit: ${title}`, exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Body (Markdown)', exact: true })).toHaveText(/Preview heading/);
  await page.getByLabel('Title', { exact: true }).fill(`${title} edited`);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('heading', { name: `${title} edited`, exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('list.png'), fullPage: true });

  await page.getByRole('button', { name: `Delete: ${title} edited`, exact: true }).click();
  const deletion = page.waitForResponse((response) => response.url().endsWith(`${apiPath}/${notificationId}`) && response.request().method() === 'DELETE');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  expect((await deletion).ok()).toBe(true);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { name: `${title} edited`, exact: true })).toHaveCount(0);
  expect((await context.request.get(`${apiPath}/${notificationId}`)).status()).toBe(404);
  createdNotificationIds.delete(notificationId);
  expect(errors).toEqual([]);
});

test('personal poll preview stays inert and its recipient can vote', async ({ page, context }, testInfo) => {
  await context.addCookies([accounts.admin.cookie]);
  const title = `Personal browser poll ${testInfo.project.name} ${Date.now()}`;

  await page.goto(managementPath);
  await page.getByRole('button', { name: 'New notification', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('textbox', { name: 'Body (Markdown)', exact: true }).fill('A private **poll** for the browser test recipient.');
  await page.getByRole('combobox', { name: 'Audience', exact: true }).selectOption('personal');
  await page.getByLabel(/^Discord user ID/).fill(accounts.member.subject);
  await page.getByRole('button', { name: 'Add poll', exact: true }).click();
  await page.getByLabel('Question', { exact: true }).fill('Which option should we choose?');
  await page.getByRole('textbox', { name: 'Option 1', exact: true }).fill('First choice');
  await page.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Second choice');
  await page.getByText('Images', { exact: true }).first().click();
  const optionImages = page.getByRole('textbox', { name: 'Option 1 images (one URL per line)', exact: true });
  await optionImages.pressSequentially('/favicon.ico');
  await expect(optionImages).toBeVisible();
  await expect(optionImages).toHaveValue('/favicon.ico');
  const tomorrow = new Date(Date.now() + 86_400_000);
  const deadline = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await page.getByLabel(/^Deadline/).fill(deadline);
  await page.screenshot({ path: testInfo.outputPath('poll-editor.png'), fullPage: true });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Preview', exact: true }).getByRole('radio', { name: 'First choice' })).toBeDisabled();
  const creation = page.waitForResponse((response) => response.url().endsWith(apiPath) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Publish notification', exact: true }).click();
  const created = await creation;
  expect(created.ok()).toBe(true);
  const notificationId = adminNotificationCodec.decode(await created.json()).data.id;
  createdNotificationIds.add(notificationId);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();

  // The publishing admin is not the recipient of this private notification.
  expect((await context.request.get(`/api/notifications/${notificationId}`)).status()).toBe(404);
  await context.addCookies([accounts.member.cookie]);
  const session = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/session');
  await page.goto('/workshop');
  // The session effect marks client initialization; SSR menu buttons can be
  // visible before their click handlers are attached.
  expect((await session).ok()).toBe(true);
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Open filters and settings', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Notifications(?:, \d+ unread)?$/ }).click();
  } else {
    await page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/ }).click();
  }
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('radio', { name: 'First choice', exact: true }).check();
  await page.getByRole('button', { name: 'Submit vote', exact: true }).click();
  await expect(page.getByText('Vote submitted.', { exact: true })).toBeVisible();
  const details = await context.request.get(`/api/notifications/${notificationId}`);
  expect(details.ok()).toBe(true);
  const voted = notificationDetailsCodec.decode(await details.json()).data;
  expect(voted.polls[0]?.voterCount).toBe(1);
  expect(voted.polls[0]?.selectedOptionIds).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath('poll-voted.png'), fullPage: true });
});
