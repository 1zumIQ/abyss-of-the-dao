import { expect, test } from '@playwright/test';
import { formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import { OPENING_NAME_MAX_LENGTH } from '@daoyuan/domain/opening/contracts';
import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { ccText } from '../src/i18n';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';

let server: Server | undefined;
let port: number;

test.beforeAll(async () => {
  const artifactDirectory = process.env.CHARACTER_CREATOR_ARTIFACT_DIR;
  if (!artifactDirectory) throw new Error('Set CHARACTER_CREATOR_ARTIFACT_DIR to the existing character creator build directory, including debug runtime assets.');
  const [rawRegex, runtime] = await Promise.all([
    readFile(path.join(artifactDirectory, 'character-creator.regex.json'), 'utf8'),
    readFile(path.join(artifactDirectory, 'vue.runtime.global.prod.js')),
  ]);
  const regex = regexEntrySchemaV1.parse(JSON.parse(rawRegex));
  const fenceStart = '```html\n';
  const fenceEnd = '\n```';
  if (!regex.replaceString.startsWith(fenceStart) || !regex.replaceString.endsWith(fenceEnd)) {
    throw new Error('The compiled character creator Regex must contain one fenced HTML document.');
  }
  // Only the host identity/event boundary is supplied. Vue, the bundled Zod, the directory
  // client, draft codecs, storage and production bootstrap all remain real.
  const identity = {
    characterId: 0,
    characters: [{ name: `《道渊》v${formatCardCoreVersionLabel('5.3.0')}`, avatar: 'http-card.png', chat: 'http-opening',
      data: { name: `《道渊》v${formatCardCoreVersionLabel('5.3.0')}`, alternate_greetings: ['[重塑仙缘]'] } }],
    chat: [{ mes: '[重塑仙缘]', is_user: false, swipe_id: 0, variables: [{ stat_data: {} }] }],
    chatMetadata: {},
  };
  const host = `const context = ${JSON.stringify(identity)};
    context.getCurrentChatId = () => 'http-opening';
    context.eventSource = { on() {}, removeListener() {} };
    window.SillyTavern = { getContext: () => context };
    window.getCurrentMessageId = () => 0;`;
  const html = regex.replaceString.slice(fenceStart.length, -fenceEnd.length)
    .replace('<head>', '<head><script src="/vue.js"></script><script src="/host.js"></script>');
  const creators = '<iframe title="First creator" src="/" width="1000" height="900"></iframe>'
    + '<iframe title="Second creator" src="/" width="1000" height="900"></iframe>';
  server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const url = new URL(request.url!, 'http://localhost');
    if (url.pathname === '/vue.js' || url.pathname === '/host.js') {
      response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      response.end(url.pathname === '/vue.js' ? runtime : host);
    } else if (url.pathname === '/shared-host' || url.pathname === '/creator-container') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      const content = url.searchParams.get('layout') === 'nested'
        ? '<iframe title="Creator container" src="/creator-container" width="1050" height="1850"></iframe>'
        : creators;
      response.end(`<!doctype html><html lang="en"><head>${url.pathname === '/shared-host' ? '<script src="/host.js"></script>' : ''}</head><body>${content}</body></html>`);
    } else if (url.pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(html);
    } else {
      response.writeHead(204).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP listener.');
  port = address.port;
});

test.afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
});

for (const hostname of ['127.0.0.1', 'tavern-review.invalid']) {
  test(`production creator saves and restores a draft on HTTP ${hostname}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`http://${hostname}:${port}/`);
    const capabilities = await page.evaluate(() => ({
      secureContext: isSecureContext,
      randomUUID: typeof crypto.randomUUID,
      // eslint-disable-next-line no-restricted-syntax -- This acceptance proves the page really lacks native SubtleCrypto.
      subtle: typeof crypto.subtle,
      getRandomValues: typeof crypto.getRandomValues,
    }));
    const loopback = hostname === '127.0.0.1';
    expect(capabilities).toEqual({
      secureContext: loopback,
      randomUUID: loopback ? 'function' : 'undefined',
      subtle: loopback ? 'object' : 'undefined',
      getRandomValues: 'function',
    });
    if (!loopback) await page.setViewportSize({ width: 360, height: 800 });
    const name = page.getByRole('textbox', { name: ccText('Name'), exact: true });
    await name.fill('青禾');
    await page.getByRole('button', { name: ccText('Save and import'), exact: true }).first().click();
    await page.getByRole('button', { name: ccText('Save local draft'), exact: true }).click();
    await page.reload();
    await expect(name).toHaveValue('青禾');
    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    }));
    expect(width.content).toBeLessThanOrEqual(width.viewport + 1);
    await page.screenshot({ path: info.outputPath('restored-draft.png'), fullPage: true });
    await info.attach('browser-capabilities', { body: JSON.stringify(capabilities), contentType: 'application/json' });
    expect(errors).toEqual([]);
  });
}

test('undo restores the saved name after an oversized paste and survives reload', async ({ page }) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  const name = page.getByRole('textbox', { name: ccText('Name'), exact: true });
  const saveAndReload = async () => {
    await page.getByRole('button', { name: ccText('Save and import'), exact: true }).first().click();
    await page.getByRole('button', { name: ccText('Save local draft'), exact: true }).click();
    await page.reload();
    await expect(name).toHaveValue('青禾');
  };
  await name.fill('青禾');
  await saveAndReload();

  const fullName = '𠮷'.repeat(OPENING_NAME_MAX_LENGTH);
  await page.evaluate((text) => {
    const source = document.createElement('textarea');
    document.body.append(source);
    source.value = text;
    source.select();
    if (!document.execCommand('copy')) throw new Error('Could not copy the test name');
    source.remove();
  }, fullName + '余');
  await name.selectText();
  await name.press('ControlOrMeta+v');
  await expect(name).toHaveValue(fullName);
  await name.press('x');
  await expect(name).toHaveValue(fullName);
  await name.press('ControlOrMeta+z');
  await expect(name).toHaveValue('青禾');
  await saveAndReload();
});

test('undo restores a clipped IME selection through Creator autosave', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native IME composition requires the Chromium DevTools Protocol.');
  await page.goto(`http://127.0.0.1:${port}/`);
  const name = page.getByRole('textbox', { name: ccText('Name'), exact: true });
  const original = '青'.repeat(OPENING_NAME_MAX_LENGTH - 2) + '山中';
  await name.fill(original);
  await expect(page.getByTitle(ccText('Draft saved locally'))).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(original);
  await name.focus();
  await name.evaluate((field: HTMLInputElement) => field.setSelectionRange(field.value.length - 2, field.value.length - 1));
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'linhai', selectionStart: 6, selectionEnd: 6 });
  await session.send('Input.insertText', { text: '林海' });
  await expect(name).toHaveValue(original.replace('山', '林'));
  await expect(page.getByTitle(ccText('Draft saved locally'))).toBeVisible();
  await name.press('ControlOrMeta+z');
  await expect(name).toHaveValue(original);
  await expect(page.getByTitle(ccText('Draft saved locally'))).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(original);
});

test('loads both presets when one package title fills the code point limit', async ({ page }) => {
  // A host library must never decide which Workshop packages the creator can read.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'z', { get() { throw new Error('Unexpected host Zod access'); } });
  });
  const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
  const directory = buildOpeningDirectory(['First', 'Second'].map((name, index) => ({
    packageId: `mod:pub_v1_${'a'.repeat(32)}.opening_${index}`,
    version: '1.0.0',
    displayName: index === 0 ? 'Plain' : '书'.repeat(119) + '𠮷',
    openingPresetOrder: [entryId],
    openingPresets: {
      [entryId]: { displayName: name, scope: 'complete', values: { mode: 'simple', protagonist: { name } } },
    },
  })));
  await page.route('**/policy/region-availability.json', route => route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }));
  await page.route('**/workshop/embed/opening-presets', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: `<script>
      addEventListener('message', ({ data: message, origin }) => {
        if (message?.data?.type !== 'load') return;
        const { requestId, nonce } = message.data;
        parent.postMessage({ schemaVersion: 1, data: {
          type: 'result', requestId, nonce, directoryBytes: ${JSON.stringify(canonicalizeJson(directory))}
        } }, origin);
      });
      parent.postMessage({ schemaVersion: 1, data: { type: 'ready' } }, '*');
    </script>`,
  }));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByRole('button', { name: ccText('Workshop presets'), exact: true }).click();
  for (const name of ['First', 'Second']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
});

for (const layout of ['sibling', 'nested']) {
  test(`production creators recover after shared-owner storage changes in ${layout} frames`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const presetNavigations: string[] = [];
    await page.route('**/workshop/embed/opening-presets', (route) => {
      presetNavigations.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: '' });
    });
    await page.goto(`http://127.0.0.1:${port}/shared-host?layout=${layout}`);
    const container = layout === 'nested' ? page.frameLocator('iframe[title="Creator container"]') : page;
    const first = container.frameLocator('iframe[title="First creator"]');
    const second = container.frameLocator('iframe[title="Second creator"]');
    const firstName = first.getByRole('textbox', { name: ccText('Name'), exact: true });
    const secondName = second.getByRole('textbox', { name: ccText('Name'), exact: true });
    const firstReload = first.getByRole('button', { name: ccText('Reload draft'), exact: true });
    const secondReload = second.getByRole('button', { name: ccText('Reload draft'), exact: true });
    await expect(secondName).toBeEditable();

    const fullName = '𠮷'.repeat(OPENING_NAME_MAX_LENGTH);
    await firstName.fill(fullName + '余');
    await expect(firstName).toHaveValue(fullName);
    await first.getByRole('button', { name: ccText('Save and import'), exact: true }).first().click();
    await first.getByRole('button', { name: ccText('Save local draft'), exact: true }).click();
    await first.getByRole('dialog').getByRole('button', { name: ccText('Close'), exact: true }).click();
    await expect(secondReload).toBeVisible();
    await expect(secondName).toHaveValue('');
    await expect(firstReload).toHaveCount(0);
    await secondReload.click();
    await expect(secondName).toHaveValue(fullName);
    await expect(secondReload).toHaveCount(0);

    await secondName.fill('Second saved name');
    await second.getByRole('button', { name: ccText('Save and import'), exact: true }).first().click();
    await second.getByRole('button', { name: ccText('Save local draft'), exact: true }).click();
    await second.getByRole('dialog').getByRole('button', { name: ccText('Close'), exact: true }).click();
    await expect(firstReload).toBeVisible();
    await expect(firstName).toHaveValue(fullName);
    await expect(secondReload).toHaveCount(0);
    await firstReload.click();
    await expect(firstName).toHaveValue('Second saved name');
    await expect(firstReload).toHaveCount(0);
    expect(presetNavigations).toEqual([]);
    expect(errors).toEqual([]);
  });
}
