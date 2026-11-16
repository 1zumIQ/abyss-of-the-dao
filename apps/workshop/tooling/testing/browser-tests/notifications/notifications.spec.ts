import { test, expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import { adminMessageListCodec, adminNotificationCodec, deleteNotificationCommandCodec, notificationSendResultCodec, retractNotificationsCommandCodec, retractNotificationsResultCodec } from '@daoyuan/notifications/contracts';

import { createNotificationTestAccounts } from './accounts';

const managementPath = '/workshop/admin/notifications';
const apiPath = '/workshop/api/admin/notifications';
const origin = 'http://127.0.0.1:3000';
const managementButton = (page: Page, name: 'New announcement' | 'New message') => page.getByRole('button', { name, exact: true });

let accounts: Awaited<ReturnType<typeof createNotificationTestAccounts>>;
const createdNotificationIds = new Set<string>();

test.beforeAll(async ({ request }) => {
  // Fail before creating Preview data if the expected development server is absent.
  const response = await request.get(managementPath);
  expect(response.headers()['x-daoyuan-zone']).toBe('workshop');
  accounts = await createNotificationTestAccounts();
});

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

async function useAccount(context: BrowserContext, account: Awaited<ReturnType<typeof createNotificationTestAccounts>>['admin']) {
  await context.clearCookies();
  await context.addCookies([account.cookie]);
}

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
  expect(response.ok(), `read notification ${id}: ${response.status()} ${await response.text()}`).toBe(true);
  const current = adminNotificationCodec.decode(await response.json()).data;
  const deletion = await request.delete(`${apiPath}/${id}`, {
    headers,
    data: deleteNotificationCommandCodec.encode({ expectedContentRevision: current.contentRevision }),
  });
  expect(deletion.ok()).toBe(true);
  expect((await request.get(`${apiPath}/${id}`, { headers })).status()).toBe(404);
}

/** Opens the notification center on a fresh Workshop page; the socket join can take a few seconds. */
async function openNotificationCenter(page: Page, testInfo: TestInfo) {
  const session = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/session');
  await page.goto('/workshop');
  expect((await session).ok()).toBe(true);
  await expect(page.getByRole('button', {
    name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
  })).toBeEnabled();
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Open filters and settings', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Notifications(?:, \d+ unread)?$/ }).click();
  } else {
    await page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/ }).click();
  }
  // The list has joined its two sockets once it shows neither a skeleton nor a failure.
  // The toast layer is a region with the same name.
  const list = page.getByRole('region', { name: 'Notifications', exact: true }).and(page.locator(':not([data-app-toast-layer])'));
  await expect(list).toBeVisible();
  await expect(list.getByRole('status')).toHaveCount(0);
  await expect(list.getByRole('alert')).toHaveCount(0);
}

test('permission is resolved before publishing controls are shown', async ({ page, context }) => {
  await page.goto(managementPath);
  await expect(managementButton(page, 'New announcement')).toHaveCount(0);
  const anonymous = await context.request.get(apiPath);
  expect(anonymous.status()).toBe(401);

  await useAccount(context, accounts.member);
  await page.goto(managementPath);
  await expect(page.getByText(/can’t manage notifications/i)).toBeVisible();
  await expect(managementButton(page, 'New announcement')).toHaveCount(0);
  expect((await context.request.get(apiPath)).status()).toBe(403);
});

test('admin previews, publishes, edits and deletes through the Wiki origin', async ({ page, context }, testInfo) => {
  await useAccount(context, accounts.admin);
  expect((await context.request.get(apiPath)).status()).toBe(200);
  const title = `Notification browser test ${testInfo.project.name} ${Date.now()}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(managementPath);
  await managementButton(page, 'New announcement').click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Body (Markdown)', { exact: true }).fill('## Preview heading\n\nA **bold** update with a [Workshop link](/workshop).');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Preview heading', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Workshop link' })).toHaveAttribute('href', '/workshop');
  await page.screenshot({ path: testInfo.outputPath('editor.png'), fullPage: true });
  const creation = page.waitForResponse((response) => response.url().endsWith(`${apiPath}/sends`) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const created = await creation;
  expect(created.ok()).toBe(true);
  const notificationId = notificationSendResultCodec.decode(await created.json()).data.first.id;
  createdNotificationIds.add(notificationId);
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  // A site-wide notice reaches another account's notification center.
  await useAccount(context, accounts.member);
  await openNotificationCenter(page, testInfo);
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByText('Site-wide', { exact: true })).toBeVisible();

  await useAccount(context, accounts.admin);
  await page.goto(managementPath);
  await expect(managementButton(page, 'New announcement')).toBeVisible();
  await page.getByRole('button', { name: `Edit: ${title}`, exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Body (Markdown)', exact: true })).toHaveText(/Preview heading/);
  await page.getByLabel('Title', { exact: true }).fill(`${title} edited`);
  const edit = page.waitForResponse((response) => response.url().endsWith(`${apiPath}/${notificationId}`) && response.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await edit).ok()).toBe(true);
  await expect(page.getByRole('status', { name: 'Saved.', exact: true })).toBeVisible();
  await expect(page.getByText(`${title} edited`, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('list.png'), fullPage: true });

  await page.getByRole('button', { name: `More for ${title} edited`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  const deletion = page.waitForResponse((response) => response.url().endsWith(`${apiPath}/${notificationId}`) && response.request().method() === 'DELETE');
  await expect(page.getByRole('dialog', { name: 'Delete notification?', exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  expect((await deletion).ok()).toBe(true);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText(`${title} edited`, { exact: true })).toHaveCount(0);
  expect((await context.request.get(`${apiPath}/${notificationId}`)).status()).toBe(404);
  createdNotificationIds.delete(notificationId);
  expect(errors).toEqual([]);
});

test('personal poll preview stays inert and its recipient can vote', async ({ page, context }, testInfo) => {
  await useAccount(context, accounts.admin);
  const title = `Personal browser poll ${testInfo.project.name} ${Date.now()}`;

  await page.goto(managementPath);
  await page.getByRole('navigation', { name: 'Notification lists', exact: true }).getByRole('button', { name: /^Personal/u }).click();
  await managementButton(page, 'New message').click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByRole('textbox', { name: 'Body (Markdown)', exact: true }).fill('A private **poll** for the browser test recipient.');
  await page.getByRole('radio', { name: /Specific people/u }).check();
  await page.getByRole('combobox', { name: 'Add a recipient', exact: true }).fill(accounts.member.subject);
  await page.getByRole('combobox', { name: 'Add a recipient', exact: true }).press('Enter');
  await expect(page.getByText('1 recipients', { exact: true })).toBeVisible();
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
  const creation = page.waitForResponse((response) => response.url().endsWith(`${apiPath}/sends`) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send to 1 people', exact: true }).click();
  const created = await creation;
  expect(created.ok()).toBe(true);
  const notificationId = notificationSendResultCodec.decode(await created.json()).data.first.id;
  createdNotificationIds.add(notificationId);
  await expect(page.getByRole('status', { name: 'Saved.', exact: true })).toBeVisible();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

  // The publishing admin is not the recipient of this private notification.
  await openNotificationCenter(page, testInfo);
  await expect(page.getByRole('button', { name: new RegExp(`^${title}`) })).toHaveCount(0);

  await useAccount(context, accounts.member);
  await openNotificationCenter(page, testInfo);
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await page.getByRole('radio', { name: 'First choice', exact: true }).check();
  await page.getByRole('button', { name: 'Vote', exact: true }).click();
  await expect(page.getByText('Voted.', { exact: true })).toBeVisible();
  await expect(page.getByText('1 participants', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'First choice', exact: true })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('poll-voted.png'), fullPage: true });

  const messages = adminMessageListCodec.decode(await (await context.request.get(`${apiPath}/messages`, {
    headers: { Cookie: `${accounts.admin.cookie.name}=${accounts.admin.cookie.value}` },
  })).json()).data;
  const message = messages.items.find(item => item.id === notificationId);
  expect(message?.batchId).not.toBeNull();
  const retraction = await context.request.post(`${apiPath}/retractions`, {
    headers: { Cookie: `${accounts.admin.cookie.name}=${accounts.admin.cookie.value}`, Origin: origin },
    data: retractNotificationsCommandCodec.encode({ target: { type: 'batch', batchId: message!.batchId! } }),
  });
  expect(retraction.ok()).toBe(true);
  expect(retractNotificationsResultCodec.decode(await retraction.json()).data.retracted).toBe(1);
  expect((await context.request.get(`${apiPath}/${notificationId}`, {
    headers: { Cookie: `${accounts.admin.cookie.name}=${accounts.admin.cookie.value}` },
  })).status()).toBe(404);
  createdNotificationIds.delete(notificationId);
});
