import { expect, test } from '@playwright/test';
import { startCookieAuthFixture } from './fixtures/cookie-auth-server';
import { skipUnavailableCloudWebkit } from './fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('DPoP');

for (const transport of ['cookie', 'dpop'] as const) {
  for (const entry of ['settings', 'inline', 'download'] as const) {
    test(`Workshop React shared login ${transport} from ${entry}`, async ({ context, page }) => {
      const fixture = await startCookieAuthFixture(true, {
        consumer: 'workshop', workshopReact: true, cookieAvailable: transport === 'cookie',
      });
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      context.on('page', (opened) => opened.on('pageerror', (error) => pageErrors.push(error.message)));
      // Select a deterministic capability branch, while using native navigation,
      // Cookie storage, WebCrypto, IndexedDB and production OAuth handlers.
      await context.addInitScript(() => {
        Object.defineProperty(Document.prototype, 'hasStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(Document.prototype, 'requestStorageAccess', { configurable: true, value: undefined });
        Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });
      });
      try {
        // Same-site embeds prove Cookie availability on all engines. Cross-site
        // embeds plus denied probe writes prove automatic DPoP selection.
        await page.goto(`${transport === 'cookie' ? fixture.authOrigin : fixture.hostOrigin}/host`);
        const app = page.frameLocator('iframe[title="Wiki login"]');
        await expect(app.getByRole('heading', { name: 'Workshop 认证验收' })).toBeVisible();
        const entryButton = entry === 'settings' ? '打开设置' : entry === 'inline' ? '显示页面登录' : '下载内容';
        await app.getByRole('button', { name: entryButton, exact: true }).click();
        await app.getByRole('checkbox', { name: '我已阅读并同意', exact: true }).check();
        await app.getByRole('button', { name: '使用 Discord 登录', exact: true }).click();
        await expect(app.getByRole('button', { name: '继续 Discord 登录', exact: true })).toBeVisible();
        // Cancel prepared login before navigation. Reusing the same entry must
        // require fresh consent and must not let the old attempt open a window.
        if (entry === 'inline') {
          await app.getByRole('button', { name: '取消登录', exact: true }).click();
        } else {
          await app.getByRole('button', { name: '关闭', exact: true }).click();
          await app.getByRole('button', { name: entryButton, exact: true }).click();
        }
        await expect(app.getByRole('checkbox', { name: '我已阅读并同意', exact: true })).not.toBeChecked();
        expect(context.pages()).toHaveLength(1);
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start')).toHaveLength(0);
        await app.getByRole('checkbox', { name: '我已阅读并同意', exact: true }).check();
        await app.getByRole('button', { name: '使用 Discord 登录', exact: true }).click();
        const opened = context.waitForEvent('page');
        await app.getByRole('button', { name: '继续 Discord 登录', exact: true }).click();
        const popup = await opened;
        await expect(popup).toHaveTitle('Discord provider fixture');
        await popup.getByRole('link', { name: '授权 Discord', exact: true }).click();
        if (entry === 'settings') {
          await expect(app.getByRole('button', { name: '退出登录', exact: true })).toBeVisible();
          await app.getByRole('button', { name: '关闭', exact: true }).click();
        }
        await expect(app.getByRole('status', { name: '共享认证状态' })).toHaveText(transport === 'cookie' ? 'Cookie 已连接' : 'DPoP 已连接');
        if (entry !== 'download') await app.getByRole('button', { name: '下载内容', exact: true }).click();
        await expect(app.getByRole('status', { name: '下载结果' })).toHaveText('资源响应：204');
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start'))
          .toEqual([expect.objectContaining({ method: 'GET' })]);
        expect(fixture.evidence.some((event) => event.path === '/api/auth/dpop/attempt')).toBe(transport === 'dpop');
        const resource = fixture.evidence.find((event) => event.path.endsWith('/artifact'))!;
        expect(resource.status).toBe(204);
        if (transport === 'dpop') {
          expect(resource.authorization).toMatch(/^DPoP /u);
          expect(resource.dpop).toBeTruthy();
          expect(resource.cookie).toBe('');
        } else {
          expect(resource.authorization).toBeUndefined();
          expect(resource.cookie).not.toBe('');
        }
        await page.reload();
        await expect(app.getByRole('status', { name: '共享认证状态' })).toHaveText(transport === 'cookie' ? 'Cookie 已连接' : 'DPoP 已连接');
        await app.getByRole('button', { name: '下载内容', exact: true }).click();
        await expect(app.getByRole('status', { name: '下载结果' })).toHaveText('资源响应：204');
        await app.getByRole('button', { name: '打开设置', exact: true }).click();
        await app.getByRole('button', { name: '退出登录', exact: true }).click();
        await expect(app.getByRole('button', { name: '使用 Discord 登录', exact: true })).toBeVisible();
        await app.getByRole('button', { name: '关闭', exact: true }).click();
        await expect(app.getByRole('status', { name: '共享认证状态' })).toHaveText('未连接');
        const resourceCount = fixture.evidence.filter((event) => event.path.endsWith('/artifact')).length;
        await app.getByRole('button', { name: '下载内容', exact: true }).click();
        await expect(app.getByRole('dialog').getByRole('button', { name: '使用 Discord 登录', exact: true })).toBeVisible();
        expect(fixture.evidence.filter((event) => event.path.endsWith('/artifact'))).toHaveLength(resourceCount);
        expect(fixture.evidence.filter((event) => event.path === '/api/auth/discord/start')).toHaveLength(1);
        expect(pageErrors).toEqual([]);
        expect(fixture.errors).toEqual([]);
      } finally {
        await fixture.stop();
      }
    });
  }
}
