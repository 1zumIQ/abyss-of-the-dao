import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { test, expect, type Page, type Frame } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod';
import { openingDirectoryBridgeMessageSchemaV1, type OpeningDirectoryBridgeMessageV1 } from '@daoyuan/domain/opening/bridge';
import { authSessionResponseCodec } from '@daoyuan/auth/contracts';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import type { OpeningFixtureManifest } from '@daoyuan/character-creator/opening-fixture-testing';
import { loadFixtureManifest } from './fixture';

const workshop = 'http://127.0.0.1:18766';
const bridgePath = '/workshop/embed/opening-presets';
const directoryPath = '/workshop/api/registry/opening-directory';
const object = z.record(z.string(), z.json());
const metricsSchema = z.object({
  bridgeDocuments: z.number(), apiRequests: z.number(),
  pointerReads: z.number(), indexReads: z.number(), directoryReads: z.number(),
  sessionReads: z.number(), authTransitions: z.number(),
  fixture: z.object({ kind: z.literal('local-signed-publication'), authMode: z.literal(true) }),
});
let fixture: OpeningFixtureManifest;

test.beforeAll(async () => {
  if (!process.env.OPENING_TAVERN_FIXTURE) throw new Error('Set OPENING_TAVERN_FIXTURE to the current isolated fixture.json.');
  const artifactDirectory = process.env.CHARACTER_CREATOR_ARTIFACT_DIR;
  if (!artifactDirectory) throw new Error('Set CHARACTER_CREATOR_ARTIFACT_DIR to the compiled creator artifact directory.');
  fixture = await loadFixtureManifest(process.env.OPENING_TAVERN_FIXTURE);
  const [selected, seeded] = await Promise.all([
    readFile(path.join(artifactDirectory, 'character-creator.regex.json'), 'utf8'),
    readFile(path.join(fixture.root, 'compiled-regex.json'), 'utf8'),
  ]);
  expect(canonicalizeJson(regexEntrySchemaV1.parse(JSON.parse(seeded))))
    .toBe(canonicalizeJson(regexEntrySchemaV1.parse(JSON.parse(selected))));
});

async function creatorFrame(page: Page): Promise<Frame> {
  let result: Frame | undefined;
  await expect.poll(async () => {
    for (const frame of page.frames()) {
      if (await frame.getByRole('link', { name: /Reshape Your Fate, return to character and mode|重塑仙缘，返回人物与模式/u }).isVisible().catch(() => false)) {
        result = frame; return true;
      }
    }
    return false;
  }).toBe(true);
  if (!result) throw new Error('The real creator did not render.');
  await result.getByRole('combobox', { name: /Language|语言/u, exact: true }).selectOption('zh');
  return result;
}

async function prepareAuthChat(page: Page, card: OpeningFixtureManifest['cards'][number]): Promise<string> {
  const identity = await page.request.get(`${fixture.url}/opening-e2e/identity.json`);
  expect(await identity.json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  const chats = path.join(fixture.data, 'default-user/chats', card.avatar.replace(/\.png$/u, ''));
  // Each run receives a new copy of the untouched seeded control chat. Repeating
  // auth acceptance never reuses another browser journey's saved creator draft.
  const rows = (await readFile(path.join(chats, 'opening-control.jsonl'), 'utf8')).trim().split('\n')
    .map((row) => object.parse(JSON.parse(row)));
  const chatName = `opening-auth-${randomUUID()}`;
  rows[0]!.chat_metadata = { ...object.parse(rows[0]!.chat_metadata), integrity: randomUUID() };
  await writeFile(path.join(chats, `${chatName}.jsonl`), `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`, { flag: 'wx' });
  await page.goto(fixture.url);
  await expect(page).toHaveTitle(/SillyTavern/u);
  await page.waitForFunction((avatar) => {
    const host = window as unknown as {
      SillyTavern?: { getContext(): { characters: { avatar: string }[] } };
      TavernHelper?: { generate?: unknown };
    };
    return typeof host.SillyTavern?.getContext === 'function'
      && typeof host.TavernHelper?.generate === 'function'
      && host.SillyTavern.getContext().characters.some((entry) => entry.avatar === avatar);
  }, card.avatar);
  await page.evaluate(async ({ avatar, primaryWorldbook, chatName }) => {
    type Context = {
      characters: { avatar: string; data: { character_book: unknown } }[];
      selectCharacterById(index: number): Promise<void>;
      openCharacterChat(name: string): Promise<void>;
    };
    const host = window as unknown as { SillyTavern: { getContext(): Context } };
    const context = host.SillyTavern.getContext();
    const index = context.characters.findIndex((entry) => entry.avatar === avatar);
    if (index < 0) throw new Error('The isolated card is missing.');
    const worldInfo: {
      convertCharacterBook(input: unknown): unknown;
      saveWorldInfo(name: string, data: unknown, immediate: boolean): Promise<void>;
      updateWorldInfoList(): Promise<void>;
    } = await import(new URL('/scripts/world-info.js', location.href).href);
    await worldInfo.saveWorldInfo(primaryWorldbook, worldInfo.convertCharacterBook(context.characters[index]!.data.character_book), true);
    await worldInfo.updateWorldInfoList();
    await context.selectCharacterById(index);
    await host.SillyTavern.getContext().openCharacterChat(chatName);
  }, { ...card, chatName });
  await page.waitForFunction(() => {
    const host = window as unknown as { Mvu?: { getMvuData?: (options: unknown) => { stat_data?: { 主角?: { 姓名?: unknown } } } } };
    return host.Mvu?.getMvuData?.({ type: 'message', message_id: 0 })?.stat_data?.主角?.姓名 === '未知';
  }, undefined, { timeout: 90000 });
  await page.evaluate(async () => {
    const host = window as unknown as { SillyTavern: { getContext(): { saveChat(): Promise<void> } } };
    await host.SillyTavern.getContext().saveChat();
  });
  return chatName;
}

for (const version of OPENING_CORE_VERSIONS) {
  test(`${version} real consumer preview resumes the same creator after a local authenticated return`, async ({ page, context }, info) => {
    const readMetrics = async () => metricsSchema.parse(await (await page.request.get(`${workshop}/__fixture/metrics`)).json());
    const baseline = await readMetrics(); // Fails immediately if the fixture was started without --auth.
    const messages: Array<{ receiver: string; origin: string; fromParent: boolean; message: OpeningDirectoryBridgeMessageV1 }> = [];
    const requests: Array<{ method: string; pathname: string }> = [];
    const errors: string[] = [];
    const prefix = 'opening-auth-observation:';
    // A passive observer records the public postMessage protocol. It does not
    // replace host globals, send forged results or intercept production fetches.
    await context.addInitScript(({ workshop, prefix }) => {
      window.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (event.origin !== workshop && location.origin !== workshop) return;
        console.debug(prefix + JSON.stringify({ receiver: location.href, origin: event.origin,
          fromParent: event.source === window.parent, message: event.data }));
      });
    }, { workshop, prefix });
    page.on('console', (entry) => {
      if (!entry.text().startsWith(prefix)) return;
      const observation = z.object({ receiver: z.string(), origin: z.string(), fromParent: z.boolean(), message: z.unknown() })
        .parse(JSON.parse(entry.text().slice(prefix.length)));
      const decoded = openingDirectoryBridgeMessageSchemaV1.safeParse(observation.message);
      if (decoded.success) messages.push({ ...observation, message: decoded.data });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.origin === workshop) requests.push({ method: request.method(), pathname: url.pathname });
    });

    const setSession = async (state: 'anonymous' | 'denied' | 'allowed') => {
      const result = await page.request.post(`${workshop}/__fixture/auth/${state}`, { headers: { Origin: workshop } });
      expect(result.status()).toBe(204);
    };
    await setSession('anonymous');
    const unauthenticatedApi = await page.request.get(`${workshop}${directoryPath}`);
    expect(unauthenticatedApi.status()).toBe(401);
    expect(unauthenticatedApi.headers()['cache-control']).toContain('no-store');
    const card = fixture.cards.find((candidate) => candidate.version === version)!;
    const chatName = await prepareAuthChat(page, card);
    const creator = await creatorFrame(page);
    await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
    await creator.getByRole('textbox', { name: '姓名', exact: true }).fill('认证归来的青禾');
    await creator.getByLabel('身份', { exact: true }).fill('尚未加入任何 MOD 的游方散修');
    await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
    await creator.getByRole('textbox', { name: /开场情景/u }).fill('雨后山门，保留当前步骤和已经输入的情景。');
    await creator.getByRole('button', { name: '选择开场情景预设', exact: true }).press('Enter');
    await creator.getByRole('searchbox', { name: '搜索情景与开场', exact: true }).fill('山门');
    await creator.getByRole('button', { name: '去验证', exact: true }).press('Enter');
    const gate = creator.frameLocator('iframe[title="工坊预设访问"]');
    await expect(gate.getByRole('heading', { name: 'Sign in to preview', exact: true })).toBeVisible();
    await expect(gate.getByRole('button', { name: 'Sign in with Discord', exact: true })).toBeDisabled();
    await expect.poll(() => messages.some((entry) => entry.message.data.type === 'error' && entry.message.data.code === 'unauthenticated')).toBe(true);
    const anonymous = await readMetrics();
    expect(anonymous.pointerReads).toBe(baseline.pointerReads);
    await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: info.outputPath('auth-unauthenticated.png') });

    const authReturn = await context.newPage();
    authReturn.on('pageerror', (error) => errors.push(error.message));
    await authReturn.goto(`${workshop}/__fixture/auth/return`);
    const notifySessionChange = async () => {
      await authReturn.getByRole('button', { name: 'Notify session change', exact: true }).click();
      await page.bringToFront();
    };
    await setSession('denied');
    const deniedSession = authSessionResponseCodec.decode(await (await page.request.get(`${workshop}/workshop/api/auth/session`)).json());
    expect(deniedSession.data.authenticated).toBe(true);
    expect((await page.request.get(`${workshop}${directoryPath}`)).status()).toBe(403);
    await notifySessionChange();
    await expect(gate.getByRole('heading', { name: 'No access', exact: true })).toBeVisible();
    await expect.poll(() => messages.some((entry) => entry.message.data.type === 'error' && entry.message.data.code === 'forbidden')).toBe(true);
    expect((await readMetrics()).pointerReads).toBe(baseline.pointerReads);
    await expect(creator.getByRole('heading', { name: '情景与开场预设', exact: true, level: 1 })).toBeVisible();
    await expect(creator.getByLabel('开场情景', { exact: true })).toHaveValue('雨后山门，保留当前步骤和已经输入的情景。');
    await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: info.outputPath('auth-denied.png') });

    await setSession('allowed');
    await notifySessionChange();
    await expect(creator.getByRole('button', { name: '去验证', exact: true })).toHaveCount(0);
    await expect.poll(() => messages.some((entry) => entry.message.data.type === 'result')).toBe(true);
    expect(page.frames()).toContain(creator);
    await expect(creator.getByRole('searchbox', { name: '搜索情景与开场', exact: true })).toHaveValue('山门');
    await expect(creator.getByRole('heading', { name: '情景与开场预设', exact: true, level: 1 })).toBeVisible();
    await expect(creator.getByLabel('开场情景', { exact: true })).toHaveValue('雨后山门，保留当前步骤和已经输入的情景。');
    const authorized = await readMetrics();
    expect(authorized.pointerReads - baseline.pointerReads).toBe(1);
    expect(authorized.apiRequests - anonymous.apiRequests).toBe(3); // Rejected probe, denied consumer read, then the allowed bridge read.
    const terminal = messages.filter((entry) => ['error', 'result'].includes(entry.message.data.type));
    const success = [...terminal].reverse().find((entry) => entry.message.data.type === 'result')!;
    if (success.message.data.type !== 'result') throw new Error('Missing result handshake');
    for (const prior of terminal.filter((entry) => entry.message.data.type === 'error')) {
      if (prior.message.data.type !== 'error') continue;
      expect(success.message.data.nonce).not.toBe(prior.message.data.nonce);
      expect(success.message.data.requestId).not.toBe(prior.message.data.requestId);
    }
    expect(messages.some((entry) => entry.fromParent && new URL(entry.receiver).pathname === bridgePath
      && entry.message.data.type === 'load' && success.message.data.type === 'result'
      && entry.message.data.nonce === success.message.data.nonce
      && entry.message.data.requestId === success.message.data.requestId)).toBe(true);

    await creator.getByRole('button', { name: '返回编辑', exact: true }).press('Enter');
    await creator.getByRole('button', { name: '01 人物与模式', exact: true }).press('Enter');
    await expect(creator.getByRole('textbox', { name: '姓名', exact: true })).toHaveValue('认证归来的青禾');
    await expect(creator.getByLabel('身份', { exact: true })).toHaveValue('尚未加入任何 MOD 的游方散修');
    await creator.getByRole('button', { name: '02 修行与气运', exact: true }).press('Enter');
    await creator.getByRole('button', { name: '气运预设', exact: true }).press('Enter');
    await creator.getByRole('button', { name: /^添加剑心通明，来自/u }).press('Enter');
    await expect(creator.getByRole('button', { name: '编辑剑心通明', exact: true })).toBeVisible();
    await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: info.outputPath('auth-resumed.png') });
    expect(await page.evaluate(() => typeof Reflect.get(window, 'DaoyuanWorkshopAPI'))).toBe('undefined');
    expect(await creator.evaluate(() => typeof Reflect.get(window, 'DaoyuanWorkshopAPI'))).toBe('undefined');
    expect(requests.filter((request) => request.pathname.startsWith('/workshop/api/')
      && ![directoryPath, '/workshop/api/auth/session'].includes(request.pathname))).toEqual([]);
    expect(requests.filter((request) => request.pathname.startsWith('/workshop/') && request.method !== 'GET')).toEqual([]);
    const afterSelection = await readMetrics();
    expect(afterSelection.apiRequests).toBe(authorized.apiRequests);
    expect(afterSelection.pointerReads).toBe(authorized.pointerReads);
    expect(errors).toEqual([]);
    const evidence = info.outputPath('auth-return-evidence.json');
    await writeFile(evidence, JSON.stringify({ version, chatName, baseline, anonymous, authorized, afterSelection,
      messages, requests, errors, acceptance: 'Local signed-session and access-provider transitions; real proxy, consumer preview, browser auth facade, auth-package session reader/encoder, session subscription and opening bridge. Only the Next router refresh transport uses a fixture document reload; session broadcasts update the preview in place. No Discord OAuth or remote access-provider acceptance.' }, null, 2));
    await info.attach('auth-return-evidence', { path: evidence, contentType: 'application/json' });
    await authReturn.close();
  });
}
