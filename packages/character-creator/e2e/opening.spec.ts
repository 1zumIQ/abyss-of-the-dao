import { creatorMessages } from '../src/i18n';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { test, expect, type Page, type Frame, type APIRequestContext, type TestInfo } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod';
import type { OpeningFixtureManifest } from '../src/opening-fixture-testing';
import { loadFixtureManifest } from './fixture';

const object = z.record(z.string(), z.json());
let fixture: OpeningFixtureManifest;
async function writeEvidence(info: TestInfo, name: string, value: unknown): Promise<void> {
  const destination = info.outputPath(name);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(value, null, 2));
  await info.attach(name, { path: destination, contentType: 'application/json' });
}
test.beforeAll(async () => {
  if (!process.env.OPENING_TAVERN_FIXTURE) throw new Error('Set OPENING_TAVERN_FIXTURE to the freshly prepared isolated fixture.json.');
  fixture = await loadFixtureManifest(process.env.OPENING_TAVERN_FIXTURE);
});
/** The opening's final save follows MVU's reply processing, after the reply is already visible. */
async function readCompletedChat(request: APIRequestContext, body: unknown): Promise<z.infer<typeof object>[]> {
  let chat: z.infer<typeof object>[] = [];
  await expect.poll(async () => {
    chat = z.array(object).parse(await post(request, '/api/chats/get', body));
    return object.safeParse(chat[1]?.extra).data?.daoyuanOpening !== undefined;
  }, { timeout: 90000 }).toBe(true);
  return chat;
}

async function post(request: APIRequestContext, endpoint: string, body: unknown): Promise<unknown> {
  const token = z.object({ token: z.string() }).parse(await (await request.get(`${fixture.url}/csrf-token`)).json());
  const response = await request.post(`${fixture.url}${endpoint}`, { data: body, headers: { 'X-CSRF-Token': token.token } });
  expect(response.ok(), `${endpoint} status`).toBe(true); return response.json();
}
async function creatorFrame(page: Page): Promise<Frame> {
  let result: Frame | undefined;
  await expect.poll(async () => {
    for (const frame of page.frames()) {
      const key = 'Reshape Your Fate, return to character and mode';
      const title = frame.getByRole('link', { name: creatorMessages.en[key] })
        .or(frame.getByRole('link', { name: creatorMessages.zh[key] }));
      if (await title.isVisible().catch(() => false)) { result = frame; return true; }
    }
    return false;
  }).toBe(true);
  if (!result) throw new Error('The real creator did not render.');
  await result.getByRole('button', { name: /^(?:More options|更多选项)$/u }).click();
  await result.getByRole('combobox', { name: /Language|语言/u, exact: true }).selectOption('zh');
  await result.getByRole('combobox', { name: '语言', exact: true }).press('Escape');
  return result;
}
async function setMvuMode(page: Page, mode: '随AI输出' | '额外模型解析'): Promise<void> {
  const extensions = page.getByRole('button').and(page.getByTitle('Extensions', { exact: true }));
  await extensions.click();
  // MVU localizes its labels; option values stay its stable setting values.
  // The global setting is the select without the character override's inherit choice.
  const method = page.locator('select:has(option[value="额外模型解析"]):not(:has(option[value="__inherit__"]))');
  if (!await method.isVisible()) await page.getByText(/^MVU (?:变量框架|Variable Framework)$/u).click();
  await method.selectOption(mode);
  await extensions.click();
  // MVU saves through Tavern's debounced settings save; a later reload must
  // not restore the previous journey's mode.
  await expect.poll(async () => {
    const response = object.parse(await post(page.request, '/api/settings/get', {}));
    const settings = object.parse(JSON.parse(z.string().parse(response.settings)));
    return object.safeParse(object.safeParse(settings.extension_settings).data?.mvu_settings).data?.['更新方式'];
  }).toBe(mode);
}

async function expectOpeningStatus(page: Page): Promise<void> {
  let status: Frame | undefined;
  await expect.poll(async () => {
    for (const frame of page.frames()) {
      if (!await frame.getByTitle('点击查看主角信息', { exact: true }).isVisible().catch(() => false)) continue;
      const messageId = await frame.evaluate(() => {
        const host = window as unknown as { getCurrentMessageId(): number };
        return host.getCurrentMessageId();
      });
      if (messageId === 1) { status = frame; return true; }
    }
    return false;
  }).toBe(true);
  if (!status) throw new Error('The opening reply status bar did not render.');
  const name = status.getByText('青禾', { exact: true }).first();
  // The source-card emblem pulses continuously and binds its click listener after data rendering.
  await expect(async () => {
    if (!await name.isVisible()) await status!.getByTitle('点击查看主角信息', { exact: true }).dispatchEvent('click');
    await expect(name).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30000 });
}

async function prepareCard(page: Page, avatar: string, primaryWorldbook: string, chatName: string) {
  const identity = await page.request.get(`${fixture.url}/opening-e2e/identity.json`);
  expect(await identity.json()).toEqual({ kind: fixture.kind, instanceId: fixture.instanceId });
  await page.goto(fixture.url);
  await expect(page).toHaveTitle(/SillyTavern/u);
  await page.waitForFunction(() => {
    const global = window as Window & { SillyTavern?: { getContext?: unknown }; TavernHelper?: { generate?: unknown } };
    return typeof global.SillyTavern?.getContext === 'function' && typeof global.TavernHelper?.generate === 'function';
  });
  await page.waitForFunction((avatar) => {
    const global = window as unknown as { SillyTavern: { getContext(): { characters: { avatar: string }[] } } };
    return global.SillyTavern.getContext().characters.some((card) => card.avatar === avatar);
  }, avatar);
  // Fixture setup uses the host's exported conversion and save operations. It
  // does not replace globals, helpers, fetch, generation or persistence methods.
  await page.evaluate(async ({ avatar, primaryWorldbook, chatName }) => {
    type Context = { characters: { avatar: string; data: { character_book: unknown } }[];
      selectCharacterById(id: number): Promise<void>; openCharacterChat(name: string): Promise<void>; getCurrentChatId(): string };
    const global = window as unknown as Window & { SillyTavern: { getContext(): Context } };
    const context = global.SillyTavern.getContext();
    const index = context.characters.findIndex((card) => card.avatar === avatar);
    if (index < 0) throw new Error('The requested isolated source card has not been seeded.');
    const wi: { convertCharacterBook(input: unknown): unknown; saveWorldInfo(name: string, data: unknown, immediate: boolean): Promise<void>;
      updateWorldInfoList(): Promise<void> } = await import(new URL('/scripts/world-info.js', location.href).href);
    await wi.saveWorldInfo(primaryWorldbook, wi.convertCharacterBook(context.characters[index]!.data.character_book), true);
    await wi.updateWorldInfoList();
    await context.selectCharacterById(index);
    if (global.SillyTavern.getContext().getCurrentChatId() !== chatName) await global.SillyTavern.getContext().openCharacterChat(chatName);
  }, { avatar, primaryWorldbook, chatName });
  await page.waitForFunction(() => {
    const global = window as unknown as { Mvu?: { getMvuData?: (options: unknown) => { stat_data?: { 主角?: { 姓名?: unknown } } } } };
    return typeof global.Mvu?.getMvuData === 'function'
      && global.Mvu.getMvuData({ type: 'message', message_id: 0 })?.stat_data?.主角?.姓名 === '未知';
  }, undefined, { timeout: 90000 });
  // The native MVU initialization writes through a debounce. Complete a real
  // host save before asking the creator to prove its persisted starting point.
  await page.evaluate(async () => {
    const global = window as unknown as { SillyTavern: { getContext(): { saveChat(): Promise<void> } } };
    await global.SillyTavern.getContext().saveChat();
  });
  await setMvuMode(page, '随AI输出');
}

test('real creator selects uninstalled directory sources and reuses one directory across steps', async ({ page }, info) => {
  const metrics = async () => object.parse(await (await page.request.get('http://127.0.0.1:18766/__fixture/metrics')).json());
  const instanceReads = new Map<Frame, { documents: number; apiRequests: number }>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== 'http://127.0.0.1:18766'
      || !['/workshop/embed/opening-presets', '/workshop/api/registry/opening-directory'].includes(url.pathname)) return;
    const frame = request.frame();
    const reads = instanceReads.get(frame) ?? { documents: 0, apiRequests: 0 };
    if (url.pathname.endsWith('/opening-presets')) reads.documents += 1;
    else reads.apiRequests += 1;
    instanceReads.set(frame, reads);
  });
  const before = await metrics();
  const card = fixture.cards[0]!;
  await prepareCard(page, card.avatar, card.primaryWorldbook, 'opening-visual');
  const creator = await creatorFrame(page);
  await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
  await creator.getByRole('button', { name: '工坊预设', exact: true }).press('Enter');
  await expect(creator.getByRole('heading', { name: '青丘来客', exact: true })).toBeVisible();
  const loaded = await metrics();
  // MVU initialization can replace the message iframe. Each resulting Vue/bridge
  // instance may load once; stable steps below must not cause another request.
  expect(Number(loaded.apiRequests) - Number(before.apiRequests)).toBeGreaterThanOrEqual(1);
  for (const reads of instanceReads.values()) expect(reads.apiRequests).toBeLessThanOrEqual(1);
  expect(Number(loaded.pointerReads) - Number(before.pointerReads)).toBe(Number(loaded.apiRequests) - Number(before.apiRequests));
  for (const key of ['indexReads', 'directoryReads']) expect([0, 1], key).toContain(Number(loaded[key]) - Number(before[key]));
  expect(await page.evaluate(() => typeof Reflect.get(window, 'DaoyuanWorkshopAPI'))).toBe('undefined');
  await creator.getByRole('searchbox', { name: '搜索预设', exact: true }).fill('青丘');
  // Keyboard activation also covers the gallery after its filtered iframe height changes.
  await creator.getByRole('article').filter({ has: creator.getByRole('heading', { name: '青丘来客', exact: true }) })
    .getByRole('button', { name: creatorMessages.zh['Load opening'], exact: true }).press('Enter');
  await expect(creator.getByRole('textbox', { name: /姓名/u }).first()).toHaveValue('林青');
  await expect(creator.getByRole('button', { name: '普通', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await creator.getByRole('button', { name: '简单', exact: true }).press('Enter');
  await creator.getByRole('button', { name: '02 修行与气运', exact: true }).press('Enter');
  await creator.getByRole('button', { name: '气运预设', exact: true }).press('Enter');
  await creator.getByRole('searchbox', { name: '搜索气运', exact: true }).fill('剑心通明');
  await creator.getByRole('button', { name: /^添加剑心通明，来自/u }).press('Enter');
  await expect(creator.getByRole('button', { name: '编辑剑心通明', exact: true })).toBeVisible();
  await creator.getByRole('button', { name: '功法预设', exact: true }).press('Enter');
  await creator.getByRole('searchbox', { name: '搜索功法', exact: true }).fill('青灯丹诀');
  await creator.getByRole('button', { name: /^添加青灯丹诀，来自/u }).press('Enter');
  await expect(creator.getByRole('button', { name: '编辑青灯丹诀', exact: true })).toBeVisible();
  await creator.getByRole('button', { name: '03 道侣', exact: true }).press('Enter');
  await creator.getByRole('button', { name: '道侣预设', exact: true }).press('Enter');
  await creator.getByRole('button', { name: /^添加苏晚，来自/u }).press('Enter');
  await creator.getByRole('button', { name: '道侣资料预设', exact: true }).press('Enter');
  await creator.getByRole('button', { name: /^选用沈知微，来自/u }).press('Enter');
  await expect(creator.getByRole('button', { name: '沈知微', exact: true })).toBeVisible();
  await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
  // A narrow chat column keeps the overview in a sheet opened from the dock.
  const openOverview = creator.getByRole('button', { name: '打开开局总览', exact: true });
  if (await openOverview.isVisible()) await openOverview.press('Enter');
  await expect(creator.getByText('剑心通明', { exact: true })).toBeVisible();
  const after = await metrics();
  for (const key of ['apiRequests', 'pointerReads', 'indexReads', 'directoryReads']) expect(after[key], key).toBe(loaded[key]);
  await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: info.outputPath('directory-overview.png') });
  await writeEvidence(info, 'directory-metrics.json', { before, loaded, after, instances: [...instanceReads.values()] });
});

for (const version of OPENING_CORE_VERSIONS) {
  for (const kind of ['fixed', 'generated'] as const) {
    test(`${version} actual Regex ${kind} opening persists with isolated shared worldbook`, async ({ page }, testInfo) => {
      const descriptor = fixture.cards.find((card) => card.version === version)!;
      const chatName = `opening-${kind}`;
      const errors: string[] = [];
      const priorModelRequests = (await readFile(path.join(fixture.root, 'model-requests.jsonl'), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).length;
      const exactFirstReads: z.infer<typeof object>[][] = [];
      page.on('response', (response) => {
        if (new URL(response.url()).pathname !== '/api/chats/get') return;
        const request = response.request().postDataJSON();
        if (request?.file_name !== chatName || request?.avatar_url !== descriptor.avatar) return;
        void response.json().then((input: unknown) => {
          const parsed = z.array(object).safeParse(input);
          if (parsed.success && typeof parsed.data[2]?.mes === 'string' && parsed.data[2].mes.startsWith(fixture.scenario.firstText)
            && object.safeParse(parsed.data[1]?.extra).data?.daoyuanOpening) exactFirstReads.push(parsed.data);
        }).catch(() => undefined);
      });
      page.on('pageerror', (error) => {
        // Tavern's own SVGInject can fail on a generated message's model icon; an ordinary turn does the same.
        if (!error.stack?.includes('/lib.js')) errors.push(error.message);
        console.warn(`Tavern page error: ${error.message}`);
      });
      page.on('console', (message) => { if (message.type() === 'error') console.warn(`Tavern console error: ${message.text()}`); });
      page.on('requestfailed', (request) => { console.warn(`Tavern request failed: ${request.url()} ${request.failure()?.errorText}`); });
      const beforeControl = await readFile(path.join(fixture.data, 'default-user/chats', descriptor.avatar.replace(/\.png$/u, ''), 'opening-control.jsonl'), 'utf8');
      await prepareCard(page, descriptor.avatar, descriptor.primaryWorldbook, chatName);
      const creator = await creatorFrame(page);
      await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
      await creator.getByRole('button', { name: '简单', exact: true }).press('Enter');
      await creator.getByRole('textbox', { name: /姓名/u }).first().fill('青禾');
      await creator.getByLabel('性别', { exact: true }).fill('女');
      await creator.getByLabel('身份', { exact: true }).fill(kind === 'fixed'
        ? '山门前的游方散修 {{setvar::opening_e2e_probe::changed}} <b>原始资料</b>' : '山门前的游方散修');
      await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: testInfo.outputPath('creator-profile.png') });
      await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
      if (kind === 'fixed') {
        await creator.getByRole('button', { name: '固定开场', exact: true }).press('Enter');
        await creator.getByRole('textbox', { name: /首轮正文/u }).fill(fixture.scenario.firstText);
      } else {
        await creator.getByRole('textbox', { name: /开场情景/u }).fill('青石山门，清晨启程。');
      }
      const baselineChat = z.array(object).parse(await post(page.request, '/api/chats/get', { ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar }));
      await creator.getByRole('region', { name: 'Reshape Your Fate', exact: true }).screenshot({ path: testInfo.outputPath('creator-overview.png') });
      await creator.getByRole('button', { name: /开始游戏/u }).press('Enter');
      const body = { ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar };
      try { await expect.poll(() => exactFirstReads.length, { timeout: 90000 }).toBeGreaterThan(0); }
      catch (error) {
        for (const frame of page.frames()) {
          const region = frame.getByRole('region', { name: 'Reshape Your Fate', exact: true });
          if (await region.isVisible().catch(() => false)) {
            const text = await region.innerText();
            console.warn(`Opening creator failure UI: ${text}`);
            await writeEvidence(testInfo, 'creator-failure-ui.json', { text, sameFrame: frame === creator });
          }
        }
        throw error;
      }
      const chat = exactFirstReads.at(-1)!;
      expect(chat).toHaveLength(3);
      const metadata = object.parse(chat[0]?.chat_metadata); const message = chat[1]!; const reply = chat[2]!;
      expect(message.mes).toEqual(expect.stringContaining('山门前的游方散修'));
      expect(message.mes).not.toEqual(expect.stringContaining('[重塑仙缘]'));
      expect(reply.mes).toBe(`${kind === 'generated' ? fixture.scenario.generatedFirstText : fixture.scenario.firstText}\n\n<StatusPlaceHolderImpl/>`);
      expect(reply.is_user).toBe(false);
      expect(object.parse(reply.extra).daoyuanOpeningReply).toEqual(expect.objectContaining({ schemaVersion: 1 }));
      const variables = z.array(object).parse(message.variables);
      const swipeId = z.number().parse(message.swipe_id);
      const stat = object.parse(variables[swipeId]?.stat_data);
      expect(stat.主角).toMatchObject({ 姓名: '青禾', 性别: '女' });
      expect(variables[swipeId]?.e2e_preserved).toEqual({ fixture: fixture.instanceId });
      expect(variables[0]).toEqual(z.array(object).parse(baselineChat[1]?.variables)[0]);
      expect(z.array(z.string()).parse(message.swipes)[0]).toBe('备用开场保持原样。');
      const swipeInfo = z.array(object).parse(message.swipe_info);
      const baselineInfo = z.array(object).parse(baselineChat[1]?.swipe_info);
      expect(swipeInfo[0]).toEqual(baselineInfo[0]);
      expect(swipeInfo[swipeId]).toEqual({ ...baselineInfo[swipeId], extra: {
        ...object.parse(baselineInfo[swipeId]?.extra), type: 'narrator',
        daoyuanOpeningSetup: object.parse(message.extra).daoyuanOpeningSetup,
        daoyuanOpening: object.parse(message.extra).daoyuanOpening,
      } });
      expect(message.extra).toEqual({ ...object.parse(baselineChat[1]?.extra), type: 'narrator',
        // Tavern adds an empty reasoning field to a message it puts in a prompt.
        ...(kind === 'generated' ? { reasoning: '' } : {}),
        daoyuanOpeningSetup: expect.objectContaining({ schemaVersion: 1 }),
        daoyuanOpening: expect.objectContaining({ schemaVersion: 2 }) });
      const replyVariables = z.array(object).parse(reply.variables);
      const replyStat = object.parse(replyVariables[z.number().parse(reply.swipe_id ?? 0)]?.stat_data);
      expect(replyStat.主角).toMatchObject({ 姓名: '青禾', 性别: '女' });
      expect(replyVariables[0]?.schema).toBeDefined();
      if (kind === 'generated') {
        expect(object.parse(stat.世界).当前地点).not.toBe(fixture.scenario.openingLocation);
        expect(object.parse(replyStat.世界).当前地点).toBe(fixture.scenario.openingLocation);
      }
      expect(metadata.world_info).toBe(fixture.sharedWorldbook);
      if (kind === 'fixed') expect(object.safeParse(metadata.variables).data?.opening_e2e_probe).toBeUndefined();
      const source = await post(page.request, '/api/worldinfo/get', { name: fixture.sharedWorldbook });
      expect(source).toEqual(JSON.parse(await readFile(path.join(fixture.root, 'shared-baseline.json'), 'utf8')));
      const completion = object.parse(object.parse(object.parse(message.extra).daoyuanOpening).data);
      const privateBook = object.parse(await post(page.request, '/api/worldinfo/get', { name: z.string().parse(completion.worldbookName) }));
      const entries = z.record(z.string(), object).parse(privateBook.entries);
      expect(entries['9']).toBeUndefined();
      const own = Object.values(entries).filter((entry) => entry.comment === '青禾-人物设定');
      expect(own).toHaveLength(1); expect(own[0]?.content).toContain('山门前的游方散修');
      expect(await readFile(path.join(fixture.data, 'default-user/chats', descriptor.avatar.replace(/\.png$/u, ''), 'opening-control.jsonl'), 'utf8')).toBe(beforeControl);
      await writeEvidence(testInfo, 'durable-readback.json', { chat, privateBook, errors });
      await writeEvidence(testInfo, 'initial-readback.json', baselineChat);
      await expect.poll(async () => {
        for (const frame of page.frames()) {
          if (await frame.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).isVisible().catch(() => false)) return true;
        }
        return false;
      }).toBe(false);
      await expect(page.getByText(fixture.scenario.firstText, { exact: true }).filter({ visible: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('tavern-complete.png'), fullPage: false });
      const afterReload = z.array(object).parse(await post(page.request, '/api/chats/get', body));
      expect(afterReload).toHaveLength(3);
      expect(afterReload[2]?.mes).toBe(reply.mes);
      await expectOpeningStatus(page);
      expect(object.parse(afterReload[1]?.extra).daoyuanOpening).toEqual(object.parse(message.extra).daoyuanOpening);
      await writeEvidence(testInfo, 'after-refresh-readback.json', afterReload);
      expect(await page.evaluate(() => {
        const global = window as unknown as { SillyTavern: { getContext(): { getCurrentChatId(): string } } };
        return global.SillyTavern.getContext().getCurrentChatId();
      })).toBe(chatName);
      expect(errors).toEqual([]);
      if (kind === 'generated') {
        const requests = (await readFile(path.join(fixture.root, 'model-requests.jsonl'), 'utf8')).trim().split('\n').filter(Boolean);
        expect(requests).toHaveLength(priorModelRequests + 1);
        const input = object.parse(JSON.parse(requests.at(-1)!));
        const prompts = JSON.stringify(input.messages);
        expect(prompts).toContain('青石山门，清晨启程。');
        expect(prompts).toContain('山门前的游方散修');
        expect(prompts).not.toContain('[重塑仙缘]');
        await writeEvidence(testInfo, 'local-model-request.json', input);
      }
    });
  }
}

test('native extra-model analysis processes the opening reply at floor one', async ({ page }, info) => {
  const descriptor = fixture.cards.find((card) => card.version === '5.4.2')!;
  const chatName = 'opening-extra-model';
  const requestBody = { ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar };
  await prepareCard(page, descriptor.avatar, descriptor.primaryWorldbook, chatName);
  await setMvuMode(page, '额外模型解析');
  const countRequests = async () => (await readFile(path.join(fixture.root, 'model-requests.jsonl'), 'utf8').catch(() => ''))
    .trim().split('\n').filter(Boolean).length;
  const beforeRequests = await countRequests();
  const creator = await creatorFrame(page);
  await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
  await creator.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
  await creator.getByRole('textbox', { name: /开场情景/u }).fill('青石山门，清晨启程。');
  await creator.getByRole('button', { name: '开始游戏', exact: true }).press('Enter');
  await expect.poll(async () => {
    const chat = z.array(object).parse(await post(page.request, '/api/chats/get', requestBody));
    return object.safeParse(chat[1]?.extra).data?.daoyuanOpening !== undefined;
  }, { timeout: 90000 }).toBe(true);
  const chat = z.array(object).parse(await post(page.request, '/api/chats/get', requestBody));
  expect(chat).toHaveLength(3);
  const setup = chat[1]!; const reply = chat[2]!;
  const setupVariables = z.array(object).parse(setup.variables)[z.number().parse(setup.swipe_id)]!;
  const replyVariables = z.array(object).parse(reply.variables)[z.number().parse(reply.swipe_id ?? 0)]!;
  expect(object.parse(object.parse(setupVariables.stat_data).世界).当前地点).not.toBe(fixture.scenario.openingLocation);
  expect(object.parse(object.parse(replyVariables.stat_data).世界).当前地点).toBe(fixture.scenario.openingLocation);
  expect(reply.mes).toEqual(expect.stringContaining('<StatusPlaceHolderImpl/>'));
  expect(await countRequests()).toBe(beforeRequests + 2);
  await expectOpeningStatus(page);
  await writeEvidence(info, 'extra-model-opening-readback.json', chat);
});

test('a preset that answers through a tool call writes the opening', async ({ page }, info) => {
  const descriptor = fixture.cards.find((card) => card.version === '5.4.2')!;
  const chatName = 'opening-tool-call';
  await prepareCard(page, descriptor.avatar, descriptor.primaryWorldbook, chatName);
  // As such presets do: ask for a tool, then turn its arguments into the reply
  // by wrapping the streaming processor of Tavern's own generation.
  await page.evaluate(() => {
    type Packet = { text: string; toolCalls: { function: { arguments: string } }[][] };
    type Context = { chatCompletionSettings: object;
      eventSource: { on(event: string, listener: (request: Record<string, unknown>) => void): void };
      streamingProcessor: { generate(): Promise<string>; generator(): AsyncGenerator<Packet> } | null };
    const global = window as unknown as { SillyTavern: { getContext(): Context } };
    const context = global.SillyTavern.getContext();
    Object.assign(context.chatCompletionSettings, { stream_openai: true, function_calling: true });
    context.eventSource.on('chat_completion_settings_ready', (request) => {
      const processor = global.SillyTavern.getContext().streamingProcessor;
      if (!processor) return;
      request.tools = [{ type: 'function', function: { name: 'write_story',
        parameters: { type: 'object', properties: { story: { type: 'string' } } } } }];
      const generate = processor.generate;
      processor.generate = function () {
        const packets = this.generator;
        this.generator = async function* () {
          for await (const packet of packets()) {
            const call = packet.toolCalls[0]?.[0]?.function.arguments ?? '';
            let story = '';
            try { story = (JSON.parse(call) as { story: string }).story; } catch { /* The arguments are still arriving. */ }
            yield { ...packet, text: story, toolCalls: [] };
          }
        };
        return generate.call(this);
      };
    });
  });
  const creator = await creatorFrame(page);
  await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
  await creator.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
  await creator.getByRole('button', { name: '开始游戏', exact: true }).press('Enter');
  const chat = await readCompletedChat(page.request, {
    ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar,
  });
  expect(chat).toHaveLength(3);
  expect(chat[2]?.mes).toBe(`${fixture.scenario.generatedFirstText}\n\n<StatusPlaceHolderImpl/>`);
  await expectOpeningStatus(page);
  await writeEvidence(info, 'tool-call-opening.json', chat);
});

test('failed worldbook persistence resumes after refresh without regenerating the opening', async ({ page }, info) => {
  const descriptor = fixture.cards.find((card) => card.version === '5.3.0')!;
  const chatName = 'opening-recovery';
  const requestBody = { ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar };
  const modelRequests = async () => (await readFile(path.join(fixture.root, 'model-requests.jsonl'), 'utf8').catch(() => ''))
    .trim().split('\n').filter(Boolean).length;
  await prepareCard(page, descriptor.avatar, descriptor.primaryWorldbook, chatName);
  const creator = await creatorFrame(page);
  await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
  await creator.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  // Start game sits in the overview on wide frames and in the dock on the last step otherwise.
  await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
  const beforeRequests = await modelRequests();
  const beforeChat = z.array(object).parse(await post(page.request, '/api/chats/get', requestBody));
  const beforeBook = await post(page.request, '/api/worldinfo/get', { name: fixture.sharedWorldbook });
  let rejectedBook: string | undefined;
  // Inject a transport failure only for the new book's nonempty write. Native
  // helper, host save/cache, MVU and all subsequent HTTP requests remain real.
  await page.route('**/api/worldinfo/edit', async (route) => {
    const body = object.parse(route.request().postDataJSON());
    const entries = z.record(z.string(), object).safeParse(object.safeParse(body.data).data?.entries);
    if (!rejectedBook && typeof body.name === 'string' && body.name.startsWith('道渊开局 · ')
      && entries.success && Object.values(entries.data).some((entry) => entry.comment === '青禾-人物设定')) {
      rejectedBook = body.name;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Isolated write failure' }) });
    } else await route.continue();
  });
  await creator.getByRole('button', { name: '开始游戏', exact: true }).press('Enter');
  await expect(creator.getByRole('button', { name: '换世界书重试', exact: true })).toBeEnabled();
  expect(rejectedBook).toBeDefined();
  const failedChat = z.array(object).parse(await post(page.request, '/api/chats/get', requestBody));
  expect(failedChat.slice(1)).toEqual(beforeChat.slice(1));
  // Native generation can add empty timedWorldInfo metadata; existing metadata,
  // initial message/MVU and the shared book binding must still be preserved.
  expect(failedChat[0]).toMatchObject(beforeChat[0]!);
  const orphan = object.parse(await post(page.request, '/api/worldinfo/get', { name: rejectedBook }));
  expect(orphan.entries).toEqual({});
  expect(await modelRequests()).toBe(beforeRequests);
  await page.reload();
  // The default Tavern welcome screen lists recent chats after a full reload.
  const recent = page.getByTitle('opening-recovery.jsonl', { exact: true }).filter({ hasText: descriptor.name });
  await recent.waitFor({ state: 'attached' });
  if (!await recent.isVisible()) await page.getByTitle('Show more recent chats', { exact: true }).click();
  await recent.click();
  const restored = await creatorFrame(page);
  await expect(restored.getByRole('button', { name: '换世界书重试', exact: true })).toBeEnabled();
  await restored.getByRole('button', { name: '换世界书重试', exact: true }).press('Enter');
  await expect(page.getByText(fixture.scenario.firstText, { exact: true }).filter({ visible: true })).toBeVisible();
  const chat = await readCompletedChat(page.request, requestBody);
  const metadata = object.parse(chat[0]?.chat_metadata);
  expect(metadata.world_info).not.toBe(rejectedBook);
  expect(chat).toHaveLength(3);
  expect(chat[2]?.mes).toEqual(expect.stringContaining('<StatusPlaceHolderImpl/>'));
  await expectOpeningStatus(page);
  expect(await modelRequests()).toBe(beforeRequests + 1);
  expect(await post(page.request, '/api/worldinfo/get', { name: fixture.sharedWorldbook })).toEqual(beforeBook);
  expect(await post(page.request, '/api/worldinfo/get', { name: rejectedBook })).toEqual(orphan);
  await writeEvidence(info, 'recovered-readback.json', { beforeChat, rejectedBook, orphan, chat });
  await page.screenshot({ path: info.outputPath('recovered-opening.png') });
});


test('native timed worldbook metadata can change while generating the opening', async ({ page }, info) => {
  const descriptor = fixture.cards.find((card) => card.version === '5.3.0')!;
  const chatName = 'opening-timed-metadata';
  await prepareCard(page, descriptor.avatar, descriptor.primaryWorldbook, chatName);
  const worldbook = object.parse(await post(page.request, '/api/worldinfo/get', { name: descriptor.primaryWorldbook }));
  const entries = z.record(z.string(), object).parse(worldbook.entries);
  entries['100000'] = { uid: 100000, comment: 'E2E 计时条目', content: '开局期间保持激活。',
    constant: true, disable: false, selective: false, key: [], keysecondary: [], position: 0, depth: 4,
    order: 100, sticky: 2, cooldown: 0, delay: 0, probability: 100, useProbability: true,
    excludeRecursion: true, preventRecursion: true };
  await page.evaluate<void, { name: string; worldbook: unknown }>(async ({ name, worldbook }) => {
    const wi: { saveWorldInfo(name: string, data: unknown, immediate: boolean): Promise<void> } =
      await import(new URL('/scripts/world-info.js', location.href).href);
    await wi.saveWorldInfo(name, worldbook, true);
    const global = window as unknown as { SillyTavern: { getContext(): {
      chatMetadata: Record<string, unknown>; saveChat(): Promise<void>;
    } } };
    const context = global.SillyTavern.getContext();
    context.chatMetadata.timedWorldInfo = { sticky: {}, cooldown: {} };
    await context.saveChat();
  }, { name: descriptor.primaryWorldbook, worldbook: { ...worldbook, entries } });
  const creator = await creatorFrame(page);
  await creator.getByRole('link', { name: '重塑仙缘，返回人物与模式' }).press('Enter');
  await creator.getByRole('textbox', { name: '姓名', exact: true }).fill('青禾');
  await creator.getByRole('button', { name: '04 情景与开场', exact: true }).press('Enter');
  await creator.getByRole('button', { name: '开始游戏', exact: true }).press('Enter');
  await expect(page.getByText(fixture.scenario.firstText, { exact: true }).filter({ visible: true })).toBeVisible();
  const chat = await readCompletedChat(page.request, {
    ch_name: descriptor.name, file_name: chatName, avatar_url: descriptor.avatar,
  });
  const timed = object.parse(object.parse(chat[0]?.chat_metadata).timedWorldInfo);
  expect(Object.keys(object.parse(timed.sticky)).length).toBeGreaterThan(0);
  expect(chat).toHaveLength(3);
  expect(chat[2]?.mes).toEqual(expect.stringContaining('<StatusPlaceHolderImpl/>'));
  await expectOpeningStatus(page);
  await writeEvidence(info, 'native-timed-metadata.json', chat);
});
