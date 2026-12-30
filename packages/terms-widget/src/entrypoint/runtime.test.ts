import type { InstallOptions } from './runtime';
import { describe, expect, it, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { within } from '@testing-library/react';
import type {} from '@daoyuan/config/testing/vitest-setup';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  type ScanRules,
} from '../highlighting/scan-rules';
import type { TermIndex, TermRecord } from '@daoyuan/content/terms/index';
import {
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/embed/protocol/messages';
import { createWorkshopEntryIndexV1 } from '@daoyuan/domain/entry-index';
import { decodeExternalAuthHostCapability } from '@daoyuan/auth/contracts';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index/state-event';
import {
  DEFAULT_REGIONAL_PROBE_TIMEOUT_MS,
  invalidateRegionalAvailability,
  probeRegionalAvailability,
  recordRegionalAvailability,
  REGIONAL_AVAILABILITY_PATH,
} from '@daoyuan/embed/host/regional-availability';
import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';
import { resolveEmbedFrameCopy } from '@daoyuan/embed/host/frame-copy';
import { termWidgetText } from '../messages';

// Host chrome copy comes from its catalogs, so a copy edit does not fail these tests.
const enFrame = resolveEmbedFrameCopy('en');
const zhFrame = resolveEmbedFrameCopy('zh');
// Read before any test changes the host language: these popovers render in English.
const exploreLore = termWidgetText('Explore lore');

type LegacyTermIndexV2 = TermIndex & { schemaVersion: 2 };

type TestWidgetApi = typeof window.DaoYuanTermWidget & {
  autoInstall(options?: Record<string, unknown>): Promise<{
    id: string;
    refresh(): void;
    uninstall(): void;
  } | undefined>;
};

const termIndex: LegacyTermIndexV2 = {
  schemaVersion: 2,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      imageThumb: 'https://daoyuan.mayuworld.com/characters/v52/images/%E6%9E%97%E9%9B%AA.thumb.webp?variant=small&v=1',
      imageThumbSize: { width: 240, height: 320 },
      priority: 10,
    },
  ],
};

const workshopPackageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
const workshopCharacterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const replacementWorkshopCharacterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const workshopEmbed = `${termIndex.appOrigin}/workshop/embed/packages/${encodeURIComponent(workshopPackageId)}`
  + `/releases/1.2.3/entries/${workshopCharacterEntryId}?theme=dark`;
const publishedCharacterId = '01890d57-02d8-7cc1-98a1-123456789abc';

function servePublishedEntry({ version = '1.2.3', visibility = 204 } = {}) {
  const publication = `${termIndex.appOrigin}/workshop/api/registry/packages/${encodeURIComponent(workshopPackageId)}/wiki`;
  stubFetch(async (input, init) => {
    if (init?.credentials !== 'omit') return new Response(null, { status: 403 });
    if (input === `${termIndex.appOrigin}/api/v1/workshop-wiki/visibility` && init.method === 'HEAD') {
      return new Response(null, { status: visibility });
    }
    if (input !== publication) return new Response(null, { status: 404 });
    return Response.json({ schemaVersion: 1, data: {
      packageId: workshopPackageId, published: true,
      entries: [{ entryId: publishedCharacterId, kind: 'character', version: '1.0.0', contentVersions: ['1.0.0', version] }],
    } });
  });
}

function workshopEntrySnapshot(
  revision: number,
  displayName: string,
  entryId = workshopCharacterEntryId,
) {
  return createWorkshopEntryIndexV1({
    revision,
    workshopOrigin: 'https://daoyuan.mayuworld.com',
    entries: [{
      packageId: workshopPackageId,
      packageDisplayName: '雪境奇谭',
      version: '1.2.3',
      entryId,
      kind: 'character',
      displayName,
      primaryKeys: [],
    }],
  });
}

function emptyWorkshopEntrySnapshot(revision: number) {
  return createWorkshopEntryIndexV1({
    revision,
    workshopOrigin: 'https://daoyuan.mayuworld.com',
    entries: [],
  });
}

function publishWorkshopApi(getEntry: () => Promise<unknown>): void {
  Object.defineProperty(window, 'DaoyuanWorkshopAPI', {
    configurable: true,
    value: Object.freeze({
      open: vi.fn(),
      getEntry,
      getImages: vi.fn(),
    }),
  });
}

function termIndexWithRecord(overrides: Partial<TermRecord>): LegacyTermIndexV2 {
  return {
    ...termIndex,
    records: [
      {
        ...termIndex.records[0],
        ...overrides,
      },
    ],
  };
}

function termIndexWithRecords(records: TermRecord[]): LegacyTermIndexV2 {
  return {
    ...termIndex,
    records,
  };
}

function messageBodyScanRules(selector = '.mes_text'): ScanRules {
  return {
    roots: [
      {
        match: { type: 'selector', value: selector },
        eligibility: 'any',
      },
    ],
    skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
  };
}

function tavernMessageBodyScanRules(selector = '.mes_text'): ScanRules {
  return {
    roots: [
      {
        match: { type: 'selector', value: selector },
        eligibility: 'tavern-assistant-message',
      },
    ],
    skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
  };
}

function rootScanRules(selector: string): ScanRules {
  return {
    roots: [
      {
        match: { type: 'selector', value: selector },
        eligibility: 'any',
      },
    ],
    skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
  };
}

/**
 * Resolves on the next MutationObserver delivery. Observers are called in
 * creation order within one delivery, so this probe, created after the
 * widget's observer, is called after the widget handled every mutation made so
 * far; the highlight pass the widget queued in that call runs before the
 * probe's continuation.
 */
function nextObserverDelivery(): Promise<void> {
  const target = document.createElement('div');
  return new Promise((resolve) => {
    const probe = new MutationObserver(() => {
      probe.disconnect();
      resolve();
    });
    probe.observe(target, { attributes: true });
    target.setAttribute('data-observer-probe', '');
  });
}

/**
 * Waits until the widget handled the mutations made so far and the passes
 * they caused, including one more delivery for mutations those passes made.
 * For assertions that nothing changed; outcomes that change the page are
 * awaited with `vi.waitFor`.
 */
async function widgetPassesSettled(): Promise<void> {
  await nextObserverDelivery();
  await nextObserverDelivery();
}

/**
 * A Workshop snapshot that records whether the widget has read it. The widget
 * decodes a snapshot and applies the result in the same step, so once it was
 * read, its outcome is on the page.
 */
function observedSnapshot<T extends object>(snapshot: T): { value: T; read(): boolean } {
  let read = false;
  const value = new Proxy(snapshot, {
    get(target, key, receiver) {
      // Promise resolution probes `then`; only the widget's decoding reads the rest.
      if (key !== 'then') read = true;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  return { value, read: () => read };
}

/** Waits until the first highlighted term resolves to a Workshop record. */
async function workshopTermApplied(): Promise<void> {
  await vi.waitFor(() => expect(document.querySelector('dao-term')?.getAttribute('data-term-id')).toMatch(/^workshop:/u));
}

function stubFetch(fetchMock: typeof fetch): void {
  vi.stubGlobal('fetch', fetchMock);
}

/**
 * Stubs term index requests that settle only when answered or aborted; returns
 * each request's signal and answer.
 */
function stubPendingFetch(): Array<{ signal: AbortSignal; respond(response: Response): void }> {
  const requests: Array<{ signal: AbortSignal; respond(response: Response): void }> = [];
  stubFetch(vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      reject(new Error('Expected the term index request to include an AbortSignal.'));
      return;
    }
    requests.push({ signal, respond: resolve });
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  })) as typeof fetch);
  return requests;
}

function stubIframeWindow(iframe: HTMLIFrameElement): Window {
  const fakeWindow = { postMessage: vi.fn() } as unknown as Window;
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeWindow,
  });
  return fakeWindow;
}

function stubContentWindowForCreatedFrames(): { iframeWindow: Window; restore: () => void } {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  const fakeWindow = { postMessage: vi.fn() } as unknown as Window;
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get: () => fakeWindow,
  });

  return {
    iframeWindow: fakeWindow,
    restore: () => {
      if (descriptor) {
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', descriptor);
      } else {
        delete (HTMLIFrameElement.prototype as { contentWindow?: Window }).contentWindow;
      }
    },
  };
}

function widgetApi(): TestWidgetApi {
  return window.DaoYuanTermWidget as TestWidgetApi;
}

function expectDaoTermControlFocused(term: HTMLElement): void {
  const button = term.shadowRoot!.querySelector<HTMLButtonElement>('button')!;
  expect(term.shadowRoot!.activeElement).toBe(button);
  expect(document.activeElement).toBe(term);
}

function warmedEmbedFrame(): HTMLElement | null {
  return document.querySelector<HTMLElement>('dao-modal-frame[inert]');
}

function shadowView(frame: HTMLElement) {
  return within(frame.shadowRoot! as unknown as HTMLElement);
}

function serveTermIndex(index: unknown): void {
  stubFetch(vi.fn(async () => new Response(JSON.stringify(index), {
    headers: { 'Content-Type': 'application/json' },
  })) as typeof fetch);
}

function popoverView() {
  return shadowView(document.querySelector<HTMLElement>('dao-term-popover')!);
}

const tavernEvents = {
  STREAM_TOKEN_RECEIVED: 'stream_token_received',
  GENERATION_STARTED: 'generation_started',
  GENERATION_ENDED: 'generation_ended',
  GENERATION_STOPPED: 'generation_stopped',
  CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
  MESSAGE_UPDATED: 'message_updated',
  MESSAGE_EDITED: 'message_edited',
  MESSAGE_SWIPED: 'message_swiped',
  MORE_MESSAGES_LOADED: 'more_messages_loaded',
};

function overrideNavigatorConnection(connection: { saveData?: boolean; effectiveType?: string }): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(window.navigator, 'connection');
  Object.defineProperty(window.navigator, 'connection', {
    configurable: true,
    value: connection,
  });

  return () => {
    if (descriptor) {
      Object.defineProperty(window.navigator, 'connection', descriptor);
      return;
    }

    delete (window.navigator as Navigator & { connection?: unknown }).connection;
  };
}

function installWidget(overrides: Partial<InstallOptions> = {}) {
  return window.DaoYuanTermWidget.install({
    root: document.body,
    version: 'v52',
    scanRules: messageBodyScanRules(),
    origin: 'https://daoyuan.mayuworld.com',
    ...overrides,
  });
}

type TrustedModalFrame = HTMLElement & {
  loadTrusted(src: string, options?: { readyTimeoutMs?: number; timers?: VirtualTimers['port'] }): boolean;
  warm(): void;
};

/** A detached modal frame that loads `src` on the given clock once appended. */
function trustedModalFrame(src: string, clock: VirtualTimers, options: { readyTimeoutMs?: number } = {}): TrustedModalFrame {
  const frame = document.createElement('dao-modal-frame') as TrustedModalFrame;
  expect(frame.loadTrusted(src, { ...options, timers: clock.port })).toBe(true);
  return frame;
}

function findDetailIframe(frame = document.querySelector<HTMLElement>('dao-modal-frame')!) {
  return vi.waitFor(() => shadowView(frame).getByTitle<HTMLIFrameElement>(resolveEmbedFrameCopy(frame.lang).frameLabel));
}

async function installAndOpenModal(): Promise<{
  term: HTMLElement;
  frame: HTMLElement;
  iframe: HTMLIFrameElement;
}> {
  await installWidget();

  const term = document.querySelector<HTMLElement>('dao-term')!;
  term.click();
  popoverView().getByRole('button', { name: exploreLore })
    .click();

  const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
  const iframe = await findDetailIframe(frame);
  return { term, frame, iframe };
}

describe('DaoYuanTermWidget browser API', () => {
  // One runtime evaluation serves every case, as one serves a page. Its
  // singleton lives on the window, and uninstall() is its reset.
  beforeAll(async () => {
    vi.resetModules();
    await import('./runtime');
  });

  beforeEach(() => {
    invalidateRegionalAvailability(window);
    recordRegionalAvailability(window, termIndex.canonicalOrigin, 'available');
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    serveTermIndex(termIndex);
  });

  afterEach(() => {
    window.DaoYuanTermWidget?.uninstall();
    // No instance, install or registered record outlives a case.
    const state = Reflect.get(window, '__DaoYuanTermWidgetState__') as Readonly<{
      instances: ReadonlyMap<unknown, unknown>;
      pendingInstalls: ReadonlySet<unknown>;
      recordRegistry: ReadonlyMap<unknown, unknown>;
    }>;
    expect([state.instances.size, state.pendingInstalls.size, state.recordRegistry.size]).toEqual([0, 0, 0]);
    document.body.replaceChildren();
    Reflect.deleteProperty(window, '__TAURITAVERN__');
    Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('installs, loads the index, and highlights configured message nodes', async () => {
    expect(Object.keys(window.DaoYuanTermWidget).sort()).toEqual(['autoInstall', 'install', 'uninstall']);
    const instance = await installWidget();

    expect(instance.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith(
      'https://daoyuan.mayuworld.com/scripts/prod/latest/term-index/v52.json',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('reads only scalar metadata for restored floors and only once per rewritten assistant row', async () => {
    const reads = vi.fn<(id: number) => void>();
    const fullMessages = vi.fn(() => []);
    const chat = Array.from({ length: 100 }, (_, id) => ({
      is_user: id >= 50 && id % 3 === 0,
      get is_system() { reads(id); return id >= 50 && id % 3 === 1; },
      extra: id >= 50 && id % 3 === 2 ? { type: 'narrator' } : {},
      swipe_id: 1, swipes: ['old swipe', '林雪'],
      variables: [{}, { stat_data: { character: { level: 42, inventory: ['sword', 'armor'] } } }],
    }));
    vi.stubGlobal('SillyTavern', { getContext: () => ({ chat }) });
    document.body.innerHTML = '<main id="chat">' + [...chat.keys(), 999].map((id) =>
      `<div class="mes" mesid="${id}"><div class="mes_text">林雪</div></div>`).join('') + '</main>';
    await installWidget({ scanRules: DEFAULT_AUTO_INSTALL_SCAN_RULES, tavernBridge: { getChatMessages: fullMessages } });
    const assistantIds = Array.from({ length: 50 }, (_, id) => id);
    expect(Array.from(document.querySelectorAll('.mes:has(dao-term)'), (row) => Number(row.getAttribute('mesid'))))
      .toEqual(assistantIds);
    expect(fullMessages).not.toHaveBeenCalled();
    expect(reads.mock.calls.flat()).toEqual([...chat.keys()]);

    reads.mockClear();
    for (const root of document.querySelectorAll('.mes_text:has(dao-term)')) root.innerHTML = '<span>林雪</span>';
    await vi.waitFor(() => expect(document.querySelectorAll('span > dao-term')).toHaveLength(50));
    expect(reads.mock.calls.flat()).toEqual(assistantIds);
  });

  it('reuses Helper eligibility for a nonempty overlay and revalidates reused floors on host changes', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const assistant = new Set([0, 1]);
    const getChatMessages = vi.fn((id: number) => [{ message_id: id, role: assistant.has(id) ? 'assistant' : 'user' }]);
    document.body.innerHTML = '<main id="chat">' + [0, 1, 2].map((id) =>
      `<div class="mes" mesid="${id}"><div class="mes_text">林雪 雪女</div></div>`).join('') + '</main>';
    await installWidget({ scanRules: DEFAULT_AUTO_INSTALL_SCAN_RULES, tavernBridge: {
      getChatMessages, tavern_events: { MESSAGE_SWIPED: 'swiped', CHAT_CHANGED: 'changed' },
      eventOn: (event, listener) => { listeners.set(event, listener); },
    } });
    getChatMessages.mockClear();
    publishWorkshopApi(async () => workshopEntrySnapshot(1, '雪女'));
    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await vi.waitFor(() => expect(document.querySelectorAll('dao-term')).toHaveLength(4));
    expect(getChatMessages).not.toHaveBeenCalled();

    assistant.delete(0);
    listeners.get('swiped')!(0);
    await vi.waitFor(() => expect(document.querySelector('[mesid="0"] dao-term')).toBeNull());
    expect(getChatMessages.mock.calls.map(([id]) => id)).toEqual([0]);

    assistant.clear();
    assistant.add(2);
    listeners.get('changed')!();
    expect(Array.from(document.querySelectorAll('.mes:has(dao-term)'), (row) => row.getAttribute('mesid'))).toEqual(['2']);
  });

  it('installs Wiki highlighting without waiting for a pending Workshop entry snapshot', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪遇见雪女</div></main>';
    let resolveWorkshop!: (value: unknown) => void;
    publishWorkshopApi(vi.fn(() => new Promise((resolve) => {
      resolveWorkshop = resolve;
    })));

    await installWidget();

    expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪']);

    resolveWorkshop(workshopEntrySnapshot(1, '雪女'));

    await vi.waitFor(() => expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪', '雪女']));
  });

  it('accepts an empty Workshop snapshot without rebuilding the active Wiki presentation', async () => {
    let resolveWorkshop!: (value: unknown) => void;
    publishWorkshopApi(vi.fn(() => new Promise((resolve) => {
      resolveWorkshop = resolve;
    })));

    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector<HTMLElement>('dao-term-popover')?.shadowRoot
      ?.querySelector('[role="dialog"]')?.textContent).toContain('广寒宫圣女');

    const empty = observedSnapshot(emptyWorkshopEntrySnapshot(1));
    resolveWorkshop(empty.value);
    await vi.waitFor(() => expect(empty.read()).toBe(true));

    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    expect(shadowView(popover).getByRole('dialog')).toHaveTextContent('广寒宫圣女');
    expect(warmedEmbedFrame()).not.toBeNull();
    shadowView(popover).getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    expect(frame).not.toHaveAttribute('inert');
    expect(shadowView(frame).getByRole('dialog')).toBeVisible();
    expect(frame.shadowRoot!
      .querySelector('iframe')?.getAttribute('src')).toBe(
        'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
      );
  });

  it('prefers an installed Workshop homonym while preserving Wiki as an alternative', async () => {
    publishWorkshopApi(vi.fn(async () => workshopEntrySnapshot(1, '林雪')));

    await installWidget();
    await workshopTermApplied();

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.click();
    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    const dialog = popoverRoot.querySelector<HTMLElement>('[role="dialog"][aria-label="林雪"]');
    expect(dialog?.textContent).toContain(termWidgetText('Workshop · Character'));
    expect(dialog?.textContent).toContain('雪境奇谭');
    const alternatives = Array.from(
      popoverRoot.querySelectorAll<HTMLButtonElement>('button[aria-current]'),
    );
    expect(alternatives).toHaveLength(2);
    expect(alternatives[0]).toHaveAttribute('aria-current', 'true');
    expect(alternatives[1]).toHaveAttribute('aria-current', 'false');

    popoverRoot.querySelector<HTMLButtonElement>('button[aria-label="Explore lore"]')!.click();
    expect((await findDetailIframe()).src).toBe(workshopEmbed);
  });

  it('reuses the Wiki frame warmed for equivalent installed content and falls back if the document disappears', async () => {
    publishWorkshopApi(async () => workshopEntrySnapshot(1, '林雪'));
    await installWidget();
    await workshopTermApplied();
    servePublishedEntry();
    document.querySelector<HTMLElement>('dao-term')!.click();
    const wiki = await findDetailIframe();
    expect(wiki.src).toBe(`${termIndex.appOrigin}/embed/vws/characters/${publishedCharacterId}?theme=dark`);
    popoverView().getByRole('button', { name: exploreLore }).click();
    expect(await findDetailIframe()).toBe(wiki);

    const source = stubIframeWindow(wiki);
    window.dispatchEvent(new MessageEvent('message', {
      source, origin: termIndex.appOrigin, data: encodeDaoyuanEmbedMessage(createEmbedRouteChangeMessage('/embed/not-found')),
    }));
    const exact = await findDetailIframe();
    expect(exact.src).toBe(workshopEmbed);
    window.dispatchEvent(new MessageEvent('message', {
      source, origin: termIndex.appOrigin, data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Old Wiki frame')),
    }));
    expect(await findDetailIframe()).toBe(exact);
  });

  it.each([
    ['the installed content differs', { version: '1.2.4' }],
    ['Wiki browsing is closed', { visibility: 404 }],
  ] as const)('opens the installed version when %s', async (_reason, options) => {
    publishWorkshopApi(async () => workshopEntrySnapshot(1, '林雪'));
    await installWidget();
    await workshopTermApplied();
    servePublishedEntry(options);
    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore }).click();
    expect((await findDetailIframe()).src).toBe(workshopEmbed);
  });

  it('cancels a stalled Wiki lookup and opens the exact entry instead', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const clock = createVirtualTimers();
    publishWorkshopApi(async () => workshopEntrySnapshot(1, '林雪'));
    await installWidget({ timers: clock.port });
    await workshopTermApplied();
    const pending = stubPendingFetch();
    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore }).click();
    await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0));
    clock.advance(1_500);
    expect((await findDetailIframe()).src).toBe(workshopEmbed);
    expect(pending.every(({ signal }) => signal.aborted)).toBe(true);
  });

  it('keeps the current surfaces for the same revision and closes mutable surfaces before replacement', async () => {
    const sameRevision = observedSnapshot(workshopEntrySnapshot(1, '林雪'));
    const getEntry = vi.fn()
      .mockResolvedValueOnce(workshopEntrySnapshot(1, '林雪'))
      .mockResolvedValueOnce(sameRevision.value)
      .mockResolvedValueOnce(workshopEntrySnapshot(
        2,
        '林雪',
        replacementWorkshopCharacterEntryId,
      ));
    publishWorkshopApi(getEntry);

    await installWidget();
    await workshopTermApplied();

    document.querySelector<HTMLElement>('dao-term')!.click();
    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    expect(shadowView(popover).getByRole('dialog', { name: '林雪' })).toBeInTheDocument();

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await vi.waitFor(() => expect(sameRevision.read()).toBe(true));

    expect(document.querySelector('dao-term-popover')).toBe(popover);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));

    await vi.waitFor(() => expect(document.querySelector('dao-term-popover')).toBeNull());
    document.querySelector<HTMLElement>('dao-term')!.click();
    document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!
      .querySelector<HTMLButtonElement>('button[aria-label="Explore lore"]')!
      .click();
    expect((await findDetailIframe()).getAttribute('src')).toBe(
        `https://daoyuan.mayuworld.com/workshop/embed/packages/${encodeURIComponent(workshopPackageId)}`
        + `/releases/1.2.3/entries/${replacementWorkshopCharacterEntryId}?theme=dark`,
      );
  });

  it('returns to Wiki-only highlighting when the Workshop source becomes unavailable', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪遇见雪女</div></main>';
    const getEntry = vi.fn()
      .mockResolvedValueOnce(workshopEntrySnapshot(1, '雪女'))
      .mockRejectedValue(new Error('api stale'));
    publishWorkshopApi(getEntry);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await installWidget();
    await vi.waitFor(() => expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪', '雪女']));

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));

    await vi.waitFor(() => expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪']));
    expect(logged).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
      reason: 'workshop-entries-unreadable',
    }));
  });

  it('rejects unknown future term index schemas before mutating the host DOM', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(vi.fn(async () => new Response(JSON.stringify({
      schemaVersion: 4,
      data: termIndex,
    }), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    // The rejected schema version appears only in the diagnostic message.
    await expect(installWidget()).rejects.toMatchObject({ stage: 'schema', message: expect.stringContaining('schemaVersion: 4') });

    expect(document.querySelector('dao-term')).toBeNull();
  });

  it('keeps the failed term index step, URL and status distinguishable', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const indexUrl = 'https://daoyuan.mayuworld.com/scripts/terms.json';
    const cases: Array<[() => Promise<Response>, Record<string, unknown>]> = [
      [async () => { throw new TypeError('Failed to fetch'); },
        { stage: 'fetch', url: indexUrl, cause: expect.objectContaining({ name: 'TypeError' }) }],
      [async () => new Response('busy', { status: 503 }),
        { stage: 'http-status', httpStatus: 503 }],
      [async () => new Response('<html>', { status: 200 }),
        { stage: 'json', httpStatus: 200, cause: expect.objectContaining({ name: 'SyntaxError' }) }],
      [async () => new Response(JSON.stringify({ schemaVersion: 4, data: termIndex }), { status: 200 }),
        { stage: 'schema', httpStatus: 200, message: expect.stringContaining('schemaVersion: 4') }],
    ];
    for (const [respond, expected] of cases) {
      stubFetch(vi.fn(respond) as typeof fetch);
      await expect(installWidget({ indexUrl })).rejects.toMatchObject(expected);
    }
    expect(document.querySelector('dao-term')).toBeNull();
  });

  it('keeps a retained term interactive after host metadata is stripped and refreshed', async () => {
    const instance = await installWidget();
    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.removeAttribute('data-dao-registry-key');
    term.removeAttribute('data-term-kind');

    instance.refresh();
    term.click();

    const view = popoverView();
    expect(view.getByRole('dialog', { name: '林雪' })).toHaveTextContent('广寒宫圣女');
    view.getByRole('button', { name: exploreLore }).click();
    expect(await findDetailIframe()).toHaveAttribute('src', 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
  });

  it('auto-installs from latest.json and only targets Tavern assistant message bodies by default', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="user" class="mes" mesid="1" is_user="true" is_system="false">
          <div class="mes_text">用户提到林雪</div>
        </div>
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
        <div id="system" class="mes" mesid="3" is_user="false" is_system="true">
          <div class="mes_text">系统提到林雪</div>
        </div>
      </main>
    `;

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(instance?.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/scripts/prod/latest/term-index/latest.json',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(document.querySelector('#assistant dao-term')?.textContent).toBe('林雪');
    expect(document.querySelector('#user dao-term')).toBeNull();
    expect(document.querySelector('#system dao-term')).toBeNull();
  });

  it('auto-installs the data version the page asks for', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    await widgetApi().autoInstall({ root: document.body, origin: 'http://127.0.0.1:3000', version: 'v52' });
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/scripts/prod/latest/term-index/v52.json',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('auto-install is idempotent across repeated one-line imports', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;

    const first = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://localhost:3000',
    });
    const second = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://localhost:3000',
    });

    expect(second?.id).toBe(first?.id);
    const methods = Object.entries(second ?? {}).filter(([, value]) => typeof value === 'function');
    expect(methods.map(([name]) => name).sort()).toEqual(['refresh', 'uninstall']);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('times out a stalled index request and allows auto-install to retry', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const clock = createVirtualTimers();
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const requests = stubPendingFetch();
    const onInstallFailure = vi.fn();

    const stalledInstall = widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
      onInstallFailure,
      timers: clock.port,
    });

    await vi.waitFor(() => expect(requests).toHaveLength(1));
    // The read's deadline is the only timer.
    expect(clock.pending()).toBe(1);
    clock.advance(19_999);
    expect(requests[0]?.signal.aborted).toBe(false);
    clock.advance(1);
    await expect(stalledInstall).resolves.toBeUndefined();
    expect(requests[0]?.signal.aborted).toBe(true);
    expect(onInstallFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'timeout' }));

    serveTermIndex(termIndex);

    const retriedInstall = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(retriedInstall?.id).toMatch(/^dao-widget-/);
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('times out a term index body that stalls after the headers', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const clock = createVirtualTimers();
    const json = vi.fn(() => new Promise(() => undefined));
    stubFetch(vi.fn(async () => ({
      ok: true,
      status: 200,
      json,
    }) as unknown as Response) as typeof fetch);

    const install = installWidget({ timers: clock.port });
    const rejection = expect(install).rejects.toMatchObject({ stage: 'timeout', httpStatus: 200 });
    await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
    expect(clock.pending()).toBe(1);
    clock.advance(20_000);
    await rejection;
    expect(clock.pending()).toBe(0);
  });

  it('cancels an auto-install pending on the term index when uninstalled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const requests = stubPendingFetch();
    const eventOn = vi.fn(() => ({ stop: vi.fn() }));
    const tavernBridge = { eventOn, tavern_events: { MESSAGE_UPDATED: 'message_updated' } };
    const onInstallFailure = vi.fn();
    const options = { root: document.body, origin: 'http://127.0.0.1:3000', tavernBridge };

    const pending = widgetApi().autoInstall({ ...options, onInstallFailure });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    widgetApi().uninstall();

    await expect(pending).resolves.toBeUndefined();
    expect(requests[0]?.signal.aborted).toBe(true);
    expect(eventOn).not.toHaveBeenCalled();
    expect(onInstallFailure).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    document.querySelector('#chat')!.insertAdjacentHTML(
      'beforeend',
      '<div class="mes" mesid="3" is_user="false" is_system="false"><div class="mes_text">林雪再现</div></div>',
    );
    await widgetPassesSettled();
    expect(document.querySelector('dao-term')).toBeNull();

    serveTermIndex(termIndex);
    const fresh = await widgetApi().autoInstall(options);

    expect(fresh?.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledOnce();
    expect(eventOn).toHaveBeenCalledWith('message_updated', expect.any(Function));
    expect(document.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('rejects an explicit install cancelled by uninstall without touching the page', async () => {
    stubPendingFetch();

    const pending = installWidget();
    widgetApi().uninstall();

    await expect(pending).rejects.toMatchObject({ ending: 'cancelled' });
    expect(document.querySelector('dao-term')).toBeNull();
  });

  it('keeps a newer pending auto-install when a cancelled one settles', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const requests = stubPendingFetch();
    const options = { root: document.body, origin: 'http://127.0.0.1:3000' };

    const cancelled = widgetApi().autoInstall(options);
    widgetApi().uninstall();
    const second = widgetApi().autoInstall(options);
    await expect(cancelled).resolves.toBeUndefined();
    const third = widgetApi().autoInstall(options);

    expect(requests).toHaveLength(2);
    requests[1]!.respond(new Response(JSON.stringify(termIndex), { headers: { 'Content-Type': 'application/json' } }));
    const [secondInstance, thirdInstance] = await Promise.all([second, third]);
    expect(secondInstance?.id).toMatch(/^dao-widget-/);
    expect(thirdInstance).toBe(secondInstance);
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('keeps the reason a failed autoInstall resolved without an instance', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    stubFetch(vi.fn(async () => new Response('unavailable', { status: 503 })) as typeof fetch);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onInstallFailure = vi.fn();

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
      onInstallFailure,
    });

    expect(instance).toBeUndefined();
    expect(onInstallFailure).toHaveBeenCalledTimes(1);
    expect(onInstallFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'http-status', httpStatus: 503 }));
    // Production pages pass no `debug`, yet still keep the evidence and its failure ID.
    expect(warn).toHaveBeenCalledWith('DaoYuanTermWidget auto-install failed.', onInstallFailure.mock.calls[0]?.[0]);
    expect(errors).toHaveBeenCalledWith(expect.stringMatching(/\[trace=[0-9a-f]{32}\]/u), onInstallFailure.mock.calls[0]?.[0]);
  });

  it('hands an index failure to the Workshop controller under the trace its Console line prints', async () => {
    const key = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');
    const reports: { operation: string; error: unknown; diagnostics?: Record<string, unknown> }[] = [];
    // The controller's consented reporter belongs to another bundle on the Tavern page.
    Reflect.set(globalThis, key, (operation: string, error: unknown, _actionId?: string, diagnostics?: Record<string, unknown>) => {
      reports.push({ operation, error, ...(diagnostics === undefined ? {} : { diagnostics }) });
    });
    try {
      stubFetch(vi.fn(async () => new Response('unavailable', { status: 503 })) as typeof fetch);
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const failure: unknown = await installWidget().catch((error: unknown) => error);

      const printed = /\[trace=([0-9a-f]{32})\]/u.exec(String(errors.mock.calls[0]?.[0]))?.[1];
      expect(printed).toBeDefined();
      expect(reports).toEqual([{
        operation: 'term widget install',
        error: failure,
        diagnostics: { failureId: printed },
      }]);
    } finally {
      Reflect.deleteProperty(globalThis, key);
    }
  });

  it('tells every caller sharing a failed autoInstall why it failed', async () => {
    // Each failure prints its traced report line.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    let failIndex: ((response: Response) => void) | undefined;
    stubFetch(vi.fn(() => new Promise<Response>((resolve) => { failIndex = resolve; })) as typeof fetch);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const firstFailure = vi.fn();
    const secondFailure = vi.fn();
    const options = { root: document.body, origin: 'http://127.0.0.1:3000' };

    const first = widgetApi().autoInstall({ ...options, onInstallFailure: firstFailure });
    const second = widgetApi().autoInstall({ ...options, onInstallFailure: secondFailure });
    await vi.waitFor(() => expect(failIndex).toBeTypeOf('function'));
    failIndex!(new Response('unavailable', { status: 503 }));

    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
    expect(firstFailure).toHaveBeenCalledTimes(1);
    expect(secondFailure).toHaveBeenCalledWith(firstFailure.mock.calls[0]?.[0]);
  });

  it('keeps one Tavern subscription set across chat reloads and releases it on uninstall', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const subscriptions: Array<{
      event: string;
      stop: ReturnType<typeof vi.fn>;
    }> = [];
    const tavernBridge = {
      tavern_events: tavernEvents,
      eventOn: vi.fn((event: string) => {
        const stop = vi.fn();
        subscriptions.push({ event, stop });
        return { stop };
      }),
    };
    const options = {
      root: document.body,
      origin: 'http://localhost:3000',
      tavernBridge,
    };

    const first = await widgetApi().autoInstall(options);
    const initialSubscriptions = [...subscriptions];

    expect(initialSubscriptions.length).toBeGreaterThan(0);

    const chat = document.querySelector('#chat')!;
    chat.replaceChildren();
    chat.insertAdjacentHTML('beforeend', `
      <div class="mes" mesid="1" is_user="false" is_system="false">
        <div class="mes_text">林雪再次出现</div>
      </div>
    `);

    const reused = await widgetApi().autoInstall(options);
    await vi.waitFor(() => expect(document.querySelector('#chat dao-term')?.textContent).toBe('林雪'));

    expect(reused?.id).toBe(first?.id);
    expect(subscriptions).toHaveLength(initialSubscriptions.length);
    expect(initialSubscriptions.every(({ stop }) => stop.mock.calls.length === 0)).toBe(true);

    first?.uninstall();

    for (const { stop } of initialSubscriptions) {
      expect(stop).toHaveBeenCalledTimes(1);
    }

    const reinstalled = await widgetApi().autoInstall(options);
    const replacementSubscriptions = subscriptions.slice(initialSubscriptions.length);

    expect(reinstalled?.id).not.toBe(first?.id);
    expect(replacementSubscriptions).toHaveLength(initialSubscriptions.length);
    expect(replacementSubscriptions.map(({ event }) => event))
      .toEqual(initialSubscriptions.map(({ event }) => event));
    expect(replacementSubscriptions.every(({ stop }) => stop.mock.calls.length === 0)).toBe(true);
  });

  it('auto-installs on an empty #chat surface with zero eligible roots', async () => {
    document.body.innerHTML = '<main id="chat"></main>';

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(instance?.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/scripts/prod/latest/term-index/latest.json',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(document.querySelectorAll('dao-term')).toHaveLength(0);

    // Later assistant messages are observed once the install is live.
    const chat = document.querySelector('#chat')!;
    const assistant = document.createElement('div');
    assistant.className = 'mes';
    assistant.setAttribute('mesid', '2');
    assistant.setAttribute('is_user', 'false');
    assistant.setAttribute('is_system', 'false');
    assistant.innerHTML = '<div class="mes_text">林雪出现</div>';
    chat.append(assistant);

    await vi.waitFor(() => expect(document.querySelector('#chat dao-term')?.textContent).toBe('林雪'));
  });

  it('auto-installs when a bridge returns empty arrays and keeps observers live for later eligibility', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="assistant" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const tavernBridge = {
      getChatMessages: vi.fn(() => []),
    };

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
      tavernBridge,
    });

    expect(instance?.id).toMatch(/^dao-widget-/);
    // Empty bridge arrays make metadata eligibility false → no initial highlights.
    expect(document.querySelector('#assistant dao-term')).toBeNull();

    // Restore DOM-assistant path by removing the bridge override via refresh after
    // bridge starts returning unknown (non-array) so DOM eligibility can apply.
    tavernBridge.getChatMessages = vi.fn(() => {
      throw new Error('bridge unavailable');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    instance?.refresh();

    await vi.waitFor(() => expect(document.querySelector('#assistant dao-term')?.textContent).toBe('林雪'));
    instance?.refresh();
    // The cause repeats for every message and scan, so one line stands for all of them.
    expect(logged).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
      reason: 'tavern-message-unreadable',
    }));
  });

  it('skips default auto-install when the Tavern chat surface is absent', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(instance).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('auto-installs with explicit scanRules even without #chat', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';

    const instance = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
      scanRules: messageBodyScanRules(),
    });

    expect(instance?.id).toMatch(/^dao-widget-/);
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('install withDomWrite path highlights after stream token + DOM commit', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">提到</div>
        </div>
      </main>
    `;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const tavernBridge = {
      tavern_events: tavernEvents,
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
        return { stop: vi.fn() };
      }),
      retrieveDisplayedMessage: vi.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
      getChatMessages: vi.fn((messageId: number) => (
        messageId === 1 ? [{ message_id: 1, role: 'assistant', is_hidden: false }] : []
      )),
    };
    vi.stubGlobal('SillyTavern', {
      getContext: () => ({ streamingProcessor: { messageId: 1 } }),
    });

    try {
      await installWidget({
        scanRules: tavernMessageBodyScanRules('#chat > .mes .mes_text'),
        tavernBridge,
      });

      // Token schedules after-dom; subsequent message_updated forces a real apply write.
      listeners.get('stream_token_received')?.();
      document.querySelector('#message-1 .mes_text')!.textContent = '提到林雪说了很久';
      listeners.get('message_updated')?.(1);

      await vi.waitFor(() => expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪'));
      // Warm/open path still uses sealed allowlist iframe attrs.
      document.querySelector<HTMLElement>('dao-term')!.click();
      const warm = warmedEmbedFrame();
      expect(warm?.hasAttribute('inert')).toBe(true);
      const iframe = await findDetailIframe(warm!);
      expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(iframe?.getAttribute('sandbox')).toContain('allow-scripts');
      expect(iframe?.getAttribute('sandbox')).toContain('allow-storage-access-by-user-activation');
      expect(iframe?.getAttribute('allow')?.split('; ')).toEqual([
        'clipboard-write',
        'fullscreen',
        'storage-access',
        'web-share',
        'local-network-access',
        'local-network',
        'loopback-network',
      ]);
      expect(iframe?.getAttribute('sandbox')).not.toMatch(/allow-top-navigation/);
      expect(iframe?.getAttribute('tabindex')).toBe('-1');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('highlights a new message even when a prior message refresh runs before observer delivery', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">没有术语</div>
        </div>
      </main>
    `;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    await installWidget({
      scanRules: tavernMessageBodyScanRules('#chat > .mes .mes_text'),
      tavernBridge: {
        tavern_events: { MESSAGE_UPDATED: 'message_updated' },
        eventOn(event: string, listener: (...args: unknown[]) => void) {
          listeners.set(event, listener);
          return { stop: () => undefined };
        },
        retrieveDisplayedMessage(messageId: number) {
          return { get: () => document.querySelector(`#message-${messageId} .mes_text`) };
        },
      },
    });
    await widgetPassesSettled();

    // Schedule the event refresh first, then mutate DOM in the same host turn.
    // Its widget write must preserve the native observer's pending new-message record.
    listeners.get('message_updated')!(1);
    document.querySelector('#message-1 .mes_text')!.textContent = '林雪更新了';
    document.querySelector('#chat')!.insertAdjacentHTML('beforeend', `
      <div id="message-2" class="mes" mesid="2" is_user="false" is_system="false">
        <div class="mes_text">又见林雪</div>
      </div>
    `);

    await vi.waitFor(() => {
      expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
      expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪');
    });
  });

  it.each([false, true])('removes the prior hidden frame when selecting a non-embeddable term (host removal=%s)', async (hostRemovedPopover) => {
    const dualIndex = termIndexWithRecords([
      termIndex.records[0],
      {
        id: 'character:无嵌',
        kind: 'character',
        title: '无嵌',
        terms: ['无嵌'],
        summary: 'no trusted embed',
        href: 'javascript:alert(1)',
        embedHref: 'data:text/html,<p>nope</p>',
        priority: 20,
      },
    ]);
    serveTermIndex(dualIndex);
    document.body.innerHTML = '<main><div class="mes_text">林雪与无嵌</div></main>';

    await installWidget();

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));
    const lin = terms.find((el) => el.textContent === '林雪');
    const bare = terms.find((el) => el.textContent === '无嵌');
    expect(lin).toBeInstanceOf(HTMLElement);
    expect(bare).toBeInstanceOf(HTMLElement);

    lin!.click();
    expect(warmedEmbedFrame()).not.toBeNull();

    if (hostRemovedPopover) {
      document.querySelector('dao-term-popover')!.remove();
      expect(warmedEmbedFrame()).not.toBeNull();
    }

    bare!.click();

    expect(document.querySelector('dao-term-popover')).not.toBeNull();
    expect(popoverView().queryByRole('button', { name: exploreLore })).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();
  });

  /** Installs from an index that names an attacker as its app origin and opens its term. */
  async function installPoisonedIndex(origin: string): Promise<void> {
    serveTermIndex({
      ...termIndexWithRecord({
        embedHref: 'https://evil.example/embed/v52/characters/x',
        href: 'https://evil.example/v52/characters/x',
      }),
      appOrigin: 'https://evil.example',
      canonicalOrigin: 'https://evil.example',
    });
    await installWidget({ origin });
    document.querySelector<HTMLElement>('dao-term')!.click();
  }

  /** No embed is offered or warmed, and a forged frame `src` does not load under the sealed allowlist. */
  async function expectEmbedsRefused(): Promise<void> {
    expect(popoverView().queryByRole('button', { name: exploreLore })).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();

    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);
    frame.setAttribute('src', 'https://evil.example/pwn');
    await vi.waitFor(() => expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackTitle));
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    frame.remove();
  }

  it('does not permanently seal hostile install origins into the embed allowlist', async () => {
    await installPoisonedIndex('https://evil.example');
    await expectEmbedsRefused();

    window.DaoYuanTermWidget.uninstall();

    // After full uninstall the seal is cleared; product install must still work.
    serveTermIndex(termIndex);
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    await installWidget();
    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(warmedEmbedFrame()?.getAttribute('src')).toContain('daoyuan.mayuworld.com');
  });

  it('rejects poisoned index appOrigin for embeds while keeping product allowlist', async () => {
    await installPoisonedIndex('https://cdn.daoyuan.mayuworld.com');
    await expectEmbedsRefused();
  });

  it('uses Tavern Helper metadata before DOM fallbacks when filtering messages', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">用户伪装属性提到林雪</div>
        </div>
        <div id="message-2" class="mes" mesid="2" is_user="true" is_system="false">
          <div class="mes_text">林雪是真正 AI 回复</div>
        </div>
      </main>
    `;
    const tavernBridge = {
      getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => (
        options?.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: tavernMessageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
      tavernBridge,
    } as never);

    expect(document.querySelector('#message-1 dao-term')).toBeNull();
    expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪');

  });

  it('rescans only the Tavern Helper event message body', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-1" class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">没有术语</div>
        </div>
        <div id="message-2" class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">没有术语</div>
        </div>
      </main>
    `;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const tavernBridge = {
      tavern_events: {
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_SWIPED: 'message_swiped',
        MORE_MESSAGES_LOADED: 'more_messages_loaded',
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
      },
      eventOn: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
        return { stop: vi.fn() };
      }),
      retrieveDisplayedMessage: vi.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
      getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => (
        options?.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: tavernMessageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
      tavernBridge,
    } as never);

    document.querySelector('#message-1 .mes_text')!.append(document.createTextNode('，林雪'));
    document.querySelector('#message-2 .mes_text')!.append(document.createTextNode('，林雪'));
    listeners.get('character_message_rendered')?.(2);

    await vi.waitFor(() => expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪'));
    await widgetPassesSettled();
    expect(document.querySelector('#message-1 dao-term')).toBeNull();
  });

  it('highlights matching text appended inside an already processed message root', async () => {
    await installWidget();

    document.querySelector('.mes_text')!.append(document.createTextNode('，林雪回头'));

    await vi.waitFor(() => expect(document.querySelectorAll('dao-term')).toHaveLength(2));
  });

  it('does not let self-generated highlight mutations defeat maxMatchesPerRoot', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现，林雪又出现</div></main>';

    await installWidget({
      maxMatchesPerRoot: 1,
    });
    await widgetPassesSettled();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    document.querySelector('.mes_text')!.append(document.createTextNode('，林雪回头'));
    await widgetPassesSettled();

    // Message-level match budget is a hard cap across reconciles, not a per-pass allowance.
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('ignores widget-owned transient UI mutations for broad root installs', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现，林雪又出现</div></main>';

    await installWidget({
      scanRules: rootScanRules('body'),
      maxMatchesPerRoot: 1,
    });
    await widgetPassesSettled();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();
    await widgetPassesSettled();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('refreshes only affected configured roots after external mutations', async () => {
    document.body.innerHTML = `
      <main>
        <div id="changed" class="mes_text">没有术语</div>
        <div id="unchanged" class="mes_text">也没有术语</div>
      </main>
    `;

    await installWidget();

    document.querySelector('#changed')!.append(document.createTextNode('，林雪出现'));

    await vi.waitFor(() => expect(document.querySelector('#changed dao-term')?.textContent).toBe('林雪'));
    expect(document.querySelector('#unchanged dao-term')).toBeNull();
  });

  it('highlights configured message roots inside appended wrapper subtrees', async () => {
    document.body.innerHTML = '<main id="messages"></main>';

    await installWidget();

    const wrapper = document.createElement('div');
    wrapper.className = 'mes';
    wrapper.innerHTML = '<div class="mes_text">林雪出现</div>';
    document.querySelector('#messages')!.append(wrapper);

    await vi.waitFor(() => expect(wrapper.querySelector('dao-term')?.textContent).toBe('林雪'));
  });

  it('uninstall unwraps highlights, makes stale refresh inert, and allows reinstall', async () => {
    const instance = await installWidget();
    const message = document.querySelector<HTMLElement>('.mes_text')!;

    expect(message.querySelectorAll('dao-term')).toHaveLength(1);

    instance.uninstall();

    expect(message.querySelector('dao-term')).toBeNull();
    expect(message.textContent).toBe('林雪出现');

    message.append(document.createTextNode('，林雪再现'));
    instance.refresh();

    expect(message.querySelector('dao-term')).toBeNull();

    await installWidget();

    expect(message.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('uninstall removes transient UI owned by that instance', async () => {
    const instance = await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    instance.uninstall();

    expect(document.querySelector('dao-term-popover')).toBeNull();

    const nextInstance = await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore })
      .click();

    expect(document.querySelector('dao-modal-frame')).not.toBeNull();

    nextInstance.uninstall();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('rolls back failed installs before a later valid install', async () => {
    await expect(installWidget({
      scanRules: {
        roots: [
          {
            match: { type: 'selector', value: '[' },
            eligibility: 'any',
          },
        ],
        skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
      },
    })).rejects.toMatchObject({ cause: expect.objectContaining({ name: 'SyntaxError' }) });

    expect(document.querySelector('dao-term')).toBeNull();
    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(document.querySelector('dao-modal-frame')).toBeNull();

    await installWidget();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('keeps existing highlights bound to the install that created them', async () => {
    const firstIndex = termIndexWithRecord({
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/first-linxue',
    });
    const secondIndex = termIndexWithRecord({
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/second-linxue',
    });
    document.body.innerHTML = `
      <main>
        <div id="first" class="mes_text">林雪出现</div>
        <div id="second" class="mes_text">林雪出现</div>
      </main>
    `;
    const indexes = [firstIndex, secondIndex];
    serveTermIndex(indexes.shift());

    await installWidget({
      root: document.querySelector('#first')!,
    });
    await installWidget({
      root: document.querySelector('#second')!,
    });

    document.querySelector<HTMLElement>('#first dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore })
      .click();

    expect((await findDetailIframe()).getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/first-linxue?theme=dark');
  });

  it('opens a popover and then an iframe overlay from a term click', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    popoverView().getByRole('button', { name: exploreLore })
      .click();

    expect((await findDetailIframe()).getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
  });

  it('carries the resolved host theme on mounted popovers and syncs live changes', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    const popover = document.querySelector('dao-term-popover')!;
    expect(popover.getAttribute('data-theme')).toBe('dark');

    document.body.style.backgroundColor = 'rgb(244, 241, 232)';
    await vi.waitFor(() => {
      expect(popover.getAttribute('data-theme')).toBe('light');
    });

    document.body.style.backgroundColor = '';
  });

  it('themes the modal frame chrome with the host theme and syncs live changes', async () => {
    const { frame } = await installAndOpenModal();
    expect(frame.getAttribute('data-theme')).toBe('dark');

    document.body.style.backgroundColor = 'rgb(244, 241, 232)';
    await vi.waitFor(() => {
      expect(frame.getAttribute('data-theme')).toBe('light');
    });

    document.body.style.backgroundColor = '';
  });

  it.each([
    { language: 'en-US', relatedLabel: 'Related entries', characterLabel: 'Character', actionLabel: 'Explore lore', frameLabel: 'DaoYuan content frame' },
    { language: 'zh-CN', relatedLabel: '相关词条', characterLabel: '角色', actionLabel: '窥探天道', frameLabel: '道渊内容窗口' },
  ])('carries $language host copy through duplicate term selection and the selected embed', async ({ language, relatedLabel, characterLabel, actionLabel, frameLabel }) => {
    const previousLanguage = document.documentElement.lang;
    document.documentElement.lang = language;
    try {
      document.body.innerHTML = '<main><div class="mes_text">东极青木域出现</div></main>';
      stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndexWithRecords([
        {
          ...termIndex.records[0],
          id: 'character:苏琉璃',
          title: '苏琉璃',
          terms: ['苏琉璃', '东极青木域'],
          href: 'https://daoyuan.mayuworld.com/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
          embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
          priority: 10,
        },
        {
          id: 'lore:地点:89',
          kind: 'lore',
          title: '东极青木域',
          terms: ['东极青木域'],
          summary: '地点 · 青木灵气汇聚之地',
          href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
          embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
          category: '地点',
          priority: 20,
        },
      ])), {
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch);

      await installWidget();

      document.querySelector<HTMLElement>('dao-term')!.click();

      const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
      const view = shadowView(popover);
      expect(view.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();
      expect(view.getByText(relatedLabel)).toBeInTheDocument();
      const character = view.getByRole('button', { name: /苏琉璃/ });
      expect(character).toHaveAccessibleName(new RegExp(characterLabel));
      character.click();
      expect(view.getByRole('dialog', { name: '苏琉璃' })).toBeInTheDocument();

      view.getByRole('button', { name: actionLabel }).click();

      const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
      expect(shadowView(frame).getByRole('dialog', { name: frameLabel })).toBeInTheDocument();
      expect((await findDetailIframe(frame)).getAttribute('src'))
        .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83?theme=dark');
    } finally {
      document.documentElement.lang = previousLanguage;
    }
  });

  it('rebases canonical record links to the app origin from the term index', async () => {
    stubFetch(vi.fn(async () => new Response(JSON.stringify({
      ...termIndex,
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
    }), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await installWidget({
      origin: 'https://cdn.daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector('a[href]')).toBeNull();

    popoverView().getByRole('button', { name: exploreLore }).click();

    const frame = document.querySelector('dao-modal-frame')!;
    await vi.waitFor(() => expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark'));
  });

  it('does not focus the host iframe, posts parent requests, and restores focus on parent modal close', async () => {
    const iframeFocusSpy = vi.spyOn(HTMLIFrameElement.prototype, 'focus');
    const { iframeWindow, restore } = stubContentWindowForCreatedFrames();
    try {
      const { term } = await installAndOpenModal();

      expect(iframeFocusSpy).not.toHaveBeenCalled();
      expect(iframeWindow.postMessage).not.toHaveBeenCalled();

      window.dispatchEvent(new MessageEvent('message', {
        data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
        origin: 'https://daoyuan.mayuworld.com',
        source: iframeWindow,
      }));

      expect(iframeWindow.postMessage).toHaveBeenCalledWith(
        encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
        'https://daoyuan.mayuworld.com',
      );

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(iframeWindow.postMessage).toHaveBeenCalledWith(
        encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()),
        'https://daoyuan.mayuworld.com',
      );
      expect(document.querySelector('dao-modal-frame')).toBeNull();
      expectDaoTermControlFocused(term);
    } finally {
      restore();
    }
  });

  it('announces external Auth after a term embed is ready in TauriTavern', async () => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true,
      value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
    });
    const { iframeWindow, restore } = stubContentWindowForCreatedFrames();
    try {
      await installAndOpenModal();

      window.dispatchEvent(new MessageEvent('message', {
        data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
        origin: 'https://daoyuan.mayuworld.com',
        source: iframeWindow,
      }));

      const capabilities = vi.mocked(iframeWindow.postMessage).mock.calls.flatMap(
        ([value, targetOrigin]) => {
          const decoded = decodeExternalAuthHostCapability(value);
          return decoded ? [{ decoded, targetOrigin }] : [];
        },
      );
      expect(capabilities).toHaveLength(1);
      expect(capabilities[0]?.targetOrigin).toBe('https://daoyuan.mayuworld.com');
    } finally {
      restore();
    }
  });

  it('keeps host-side loading chrome visible until the iframe sends ready', async () => {
    const { frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);
    const view = shadowView(frame);
    const dialog = view.getByRole('dialog', { name: enFrame.frameLabel });

    expect(dialog).toHaveAttribute('aria-busy', 'true');
    expect(iframe).toHaveAttribute('aria-hidden', 'true');
    expect(iframe).toHaveAttribute('tabindex', '-1');
    expect(iframe).toHaveAttribute('inert');
    expect(view.getByRole('status')).toHaveTextContent(enFrame.loadingLabel);
    expect(view.getByRole('button', { name: enFrame.closeLabel })).toBeVisible();
    expect(iframe.title).toBe(enFrame.frameLabel);

    frame.setAttribute('lang', 'zh-CN');
    expect(view.getByRole('dialog', { name: zhFrame.frameLabel })).toBe(dialog);
    expect(iframe.title).toBe(zhFrame.frameLabel);
    expect(view.getByRole('status')).toHaveTextContent(zhFrame.loadingLabel);
    expect(view.getByRole('button', { name: zhFrame.closeLabel })).toBeVisible();
    frame.removeAttribute('lang');
    expect(view.getByRole('dialog', { name: enFrame.frameLabel })).toBe(dialog);

    iframe.dispatchEvent(new Event('load'));
    expect(dialog).toHaveAttribute('aria-busy', 'true');
    for (const identity of [
      { origin: 'https://evil.example', source: iframeWindow },
      { origin: 'https://daoyuan.mayuworld.com', source: window },
    ]) {
      window.dispatchEvent(new MessageEvent('message', {
        data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
        ...identity,
      }));
      expect(dialog).toHaveAttribute('aria-busy', 'true');
    }

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(dialog).toHaveAttribute('aria-busy', 'false');
    expect(iframe).not.toHaveAttribute('aria-hidden');
    expect(iframe).not.toHaveAttribute('tabindex');
    expect(iframe).not.toHaveAttribute('inert');
    expect(view.queryByRole('status')).toBeNull();
  });

  it('renders a close button without full-page guidance when the iframe fails to load', async () => {
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { frame, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));

    const view = shadowView(frame);
    const statusFrame = view.getByTitle(enFrame.statusFrameTitle);
    expect(view.queryByTitle(enFrame.frameLabel)).toBeNull();
    expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
    expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackReasons['load-error']);
    expect(view.queryByRole('link')).toBeNull();
    expect(statusFrame).toHaveAttribute('src', 'https://status.daoyuan.mayuworld.com/badge?theme=light');
    expect(statusFrame.getAttribute('sandbox')).not.toContain('allow-scripts');
    expect(view.getByAltText(enFrame.ipCheckAlt)).toHaveAttribute('src', 'https://check-ip.mayuworld.com');
    expect(view.getByRole('button', { name: enFrame.closeLabel })).toBeVisible();

    frame.setAttribute('lang', 'zh-CN');
    expect(view.getByTitle(zhFrame.statusFrameTitle)).toBe(statusFrame);
    expect(view.getByRole('status')).toHaveTextContent(zhFrame.fallbackTitle);
    view.getByRole('button', { name: zhFrame.closeLabel }).click();
    expect(frame.isConnected).toBe(false);
  });

  it('shows the host fallback when the trusted iframe reports an application error', async () => {
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Wiki embed failed', '/embed/error')),
      origin: 'https://evil.example',
      source: iframeWindow,
    }));
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.loadingLabel);

    window.dispatchEvent(new MessageEvent('message', {
      data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Wiki embed failed', '/embed/error')),
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
  });

  it('keeps the reason and path an embedded page reports', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { frame, iframe } = await installAndOpenModal();
      const iframeWindow = stubIframeWindow(iframe);
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Wiki embed failed', '/embed/error')),
        origin: 'https://daoyuan.mayuworld.com',
        source: iframeWindow,
      }));

      const view = shadowView(frame);
      expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackReasons['embed-error']);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('content frame could not load'),
        expect.objectContaining({
          reason: 'embed-error',
          reportedMessage: 'Wiki embed failed',
          reportedPath: '/embed/error',
        }),
      );
      frame.setAttribute('lang', 'zh');
      expect(view.getByRole('status')).toHaveTextContent(zhFrame.fallbackReasons['embed-error']);
    } finally {
      warn.mockRestore();
    }
  });

  it('explains a timeout by undecodable frame messages, not by the iframe load event', async () => {
    await installWidget();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const clock = createVirtualTimers();
    try {
      const open = async () => {
        const frame = trustedModalFrame('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA', clock);
        document.body.append(frame);
        const iframe = await findDetailIframe(frame);
        return { frame, iframe, iframeWindow: stubIframeWindow(iframe) };
      };

      // `load` also fires for network, CSP and error pages, so it changes no reason.
      for (const fireLoad of [false, true]) {
        const pending = await open();
        if (fireLoad) pending.iframe.dispatchEvent(new Event('load'));
        clock.advance(11_999);
        expect(shadowView(pending.frame).getByRole('status')).toHaveTextContent(enFrame.loadingLabel);
        clock.advance(1);
        expect(shadowView(pending.frame).getByRole('status'))
          .toHaveTextContent(enFrame.fallbackReasons['load-timeout']);
        expect(warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
          reason: 'load-timeout',
          loadEventFired: fireLoad,
        }));
        pending.frame.remove();
      }

      const newer = await open();
      newer.iframe.dispatchEvent(new Event('load'));
      window.dispatchEvent(new MessageEvent('message', {
        data: { schemaVersion: 3, data: { source: 'daoyuan-embed', type: 'ready' } },
        origin: 'https://daoyuan.mayuworld.com',
        source: newer.iframeWindow,
      }));
      // An unreadable message alone does not fail a frame that may still become ready.
      expect(shadowView(newer.frame).getByRole('status')).toHaveTextContent(enFrame.loadingLabel);
      clock.advance(12_000);
      expect(shadowView(newer.frame).getByRole('status'))
        .toHaveTextContent(enFrame.fallbackReasons['incompatible-messages']);
      expect(warn).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
        reason: 'incompatible-messages',
        failure: 'load-timeout',
        target: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
        loadEventFired: true,
        incompatibleMessages: 1,
        incompatibleSchemaVersion: '3',
        incompatibleType: 'ready',
      }));
      newer.frame.remove();
    } finally {
      warn.mockRestore();
    }
  });

  it('renders a closeable fallback instead of an empty modal when no source is provided', () => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);

    const view = shadowView(frame);
    expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    view.getByRole('button', { name: enFrame.closeLabel }).click();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('updates fallback controls when the frame language changes', () => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    frame.setAttribute('lang', 'en-US');
    document.body.append(frame);

    const view = shadowView(frame);
    expect(view.getByRole('button', { name: enFrame.closeLabel })).toBeVisible();
    frame.setAttribute('lang', 'zh-CN');
    view.getByRole('button', { name: zhFrame.closeLabel }).click();
    expect(frame.isConnected).toBe(false);
  });

  it('renders a closeable fallback instead of an empty modal for rejected raw sources', async () => {
    await installWidget();

    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    frame.setAttribute('src', 'https://evil.example/embed');
    document.body.append(frame);

    const view = shadowView(frame);
    expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    view.getByRole('dialog').click();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('keeps the loading shell cancelable before the iframe reports ready', async () => {
    const { term, frame } = await installAndOpenModal();

    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.loadingLabel);
    shadowView(frame).getByRole('button', { name: enFrame.closeLabel }).click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('turns a handshake timeout into a closeable fallback', async () => {
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await installWidget();

    const clock = createVirtualTimers();
    const frame = trustedModalFrame(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
      clock,
    );
    document.body.append(frame);
    await findDetailIframe(frame);

    clock.advance(12_000);

    const view = shadowView(frame);
    expect(view.getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
    expect(view.queryByTitle(enFrame.frameLabel)).toBeNull();
    expect(view.getByAltText(enFrame.ipCheckAlt)).toBeVisible();
    view.getByRole('button', { name: enFrame.closeLabel }).click();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expect(clock.pending()).toBe(0);
  });

  // The CDN marker sees the CDN request's egress; the main site may see another one.
  it('skips the detail warmup on a restricted marker but still opens the detail on request', async () => {
    await installWidget();
    invalidateRegionalAvailability(window);
    const marker = vi.fn(async () => new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'restricted' } }));
    stubFetch(marker);
    document.querySelector<HTMLElement>('dao-term')!.click();
    const warming = warmedEmbedFrame()!;
    await vi.waitFor(() => expect(warming.isConnected).toBe(false));
    expect(warming.shadowRoot!.querySelector('iframe[src], img[src]')).toBeNull();

    popoverView().getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    const iframe = await findDetailIframe(frame);
    expect(new URL(iframe.src).pathname).toBe(new URL(termIndex.records[0].embedHref!).pathname);
    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: termIndex.canonicalOrigin,
      source: stubIframeWindow(iframe),
    }));
    expect(iframe.hidden).toBe(false);
    expect(iframe.getAttribute('aria-hidden')).toBeNull();
    expect(shadowView(frame).queryByText(enFrame.fallbackReasons['region-unavailable'])).toBeNull();
    expect(marker).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(REGIONAL_AVAILABILITY_PATH), expect.anything());
  });

  // The Wiki detail route has no denial document; the main site's regional
  // redirect leaves the frame silent until its ready deadline.
  it('explains the region with Retry when a detail opened after a restricted marker never becomes ready', async () => {
    const clock = createVirtualTimers();
    await installWidget({ timers: clock.port });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    invalidateRegionalAvailability(window);
    stubFetch(vi.fn(async () => new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'restricted' } })));
    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    await findDetailIframe(frame);
    clock.advance(12_000);
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackReasons['region-unavailable']);
    expect(shadowView(frame).getByRole('button', { name: enFrame.retryLabel })).toBeVisible();
    expect(frame.shadowRoot!.querySelector('iframe, img')).toBeNull();
  });

  it.each<{ marker: string; headers: Record<string, string> }>([
    { marker: 'available', headers: { [REGIONAL_AVAILABILITY_HEADER]: 'available' } },
    { marker: 'unknown', headers: {} },
  ])('keeps the generic failure when a detail opened after an $marker marker never becomes ready', async ({ headers }) => {
    const clock = createVirtualTimers();
    await installWidget({ timers: clock.port });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    invalidateRegionalAvailability(window);
    stubFetch(vi.fn(async () => new Response(null, { headers })));
    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverView().getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    await findDetailIframe(frame);
    clock.advance(12_000);
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackReasons['load-timeout']);
    expect(shadowView(frame).getByTitle(enFrame.statusFrameTitle)).toBeInTheDocument();
  });

  it('keeps the local summary and shows a retryable explanation without a detail or diagnostics request after the main site denied the region', async () => {
    await installWidget();
    const marker = vi.fn(async () => new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'available' } }));
    stubFetch(marker);
    // Another embed on the same origin received the main site's own denial.
    recordRegionalAvailability(window, termIndex.canonicalOrigin, 'restricted');
    document.querySelector<HTMLElement>('dao-term')!.click();
    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    expect(shadowView(popover).getByRole('dialog')).toHaveTextContent(termIndex.records[0].summary!);
    const warming = warmedEmbedFrame()!;
    await vi.waitFor(() => expect(warming.isConnected).toBe(false));

    shadowView(popover).getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    expect(await shadowView(frame).findByText(enFrame.fallbackReasons['region-unavailable'])).toBeVisible();
    expect(frame.shadowRoot!.querySelector('iframe[src], img[src]')).toBeNull();
    expect(marker).not.toHaveBeenCalled();
    shadowView(frame).getByRole('button', { name: enFrame.retryLabel }).click();
    expect(new URL((await findDetailIframe(frame)).src).pathname).toBe(new URL(termIndex.records[0].embedHref!).pathname);
    expect(marker).toHaveBeenCalledTimes(1);
    shadowView(frame).getByRole('button', { name: enFrame.closeLabel }).click();
    expect(document.querySelector('dao-term')).not.toBeNull();
  });

  it('keeps a zero-argument warm() passive when the region is unknown', async () => {
    await installWidget();
    const clock = createVirtualTimers();
    invalidateRegionalAvailability(window);
    const pending = stubPendingFetch();
    const frame = trustedModalFrame(termIndex.records[0].embedHref!, clock);
    frame.warm();
    document.body.append(frame);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
    expect(pending[0].signal.aborted).toBe(true);
    await vi.waitFor(() => expect(frame.isConnected).toBe(false));
    expect(frame.shadowRoot!.querySelector('iframe')).toBeNull();
  });

  it('skips passive navigation after a blackholed marker but allows a bounded explicit detail attempt', async () => {
    const clock = createVirtualTimers();
    await installWidget({ timers: clock.port });
    invalidateRegionalAvailability(window);
    const pending = stubPendingFetch();
    document.querySelector<HTMLElement>('dao-term')!.click();
    const warm = warmedEmbedFrame()!;
    expect(warm.shadowRoot!.querySelector('iframe')).toBeNull();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
    expect(pending[0].signal.aborted).toBe(true);
    await vi.waitFor(() => expect(warm.isConnected).toBe(false));

    popoverView().getByRole('button', { name: exploreLore }).click();
    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    expect((await findDetailIframe(frame)).src).toContain('/embed/v52/');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    clock.advance(12_000);
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackReasons['load-timeout']);
    expect(warn).toHaveBeenCalled();
    shadowView(frame).getByRole('button', { name: enFrame.closeLabel }).click();
    expect(frame.shadowRoot!.querySelector('iframe, img')).toBeNull();
  });

  it('reuses an in-flight warmup on explicit open and only releases its own marker lease on close', async () => {
    await installWidget();
    invalidateRegionalAvailability(window);
    const pending = stubPendingFetch();
    document.querySelector<HTMLElement>('dao-term')!.click();
    const other = probeRegionalAvailability(window, termIndex.canonicalOrigin);
    const frame = warmedEmbedFrame()!;
    popoverView().getByRole('button', { name: exploreLore }).click();
    shadowView(frame).getByRole('button', { name: enFrame.closeLabel }).click();
    expect(pending).toHaveLength(1);
    expect(pending[0].signal.aborted).toBe(false);
    pending[0].respond(new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'available' } }));
    await expect(other).resolves.toBe('available');
    expect(frame.shadowRoot!.querySelector('iframe')).toBeNull();
    expect(frame.isConnected).toBe(false);
  });

  it('joins an in-flight regional recheck even when a previous available result is cached', async () => {
    await installWidget();
    const pending = stubPendingFetch();
    const recheck = probeRegionalAvailability(window, termIndex.canonicalOrigin, { forceRefresh: true });
    document.querySelector<HTMLElement>('dao-term')!.click();
    const frame = warmedEmbedFrame()!;
    popoverView().getByRole('button', { name: exploreLore }).click();
    expect(frame.shadowRoot!.querySelector('iframe')).toBeNull();
    pending[0].respond(new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'restricted' } }));
    await recheck;
    expect(await findDetailIframe(frame)).toBeInTheDocument();
    expect(pending).toHaveLength(1);
  });

  it('removes failed diagnostics on deliberate retry and aborts that attempt when dismissed', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { frame, iframe } = await installAndOpenModal();
    iframe.dispatchEvent(new Event('error'));
    expect(shadowView(frame).getByTitle(enFrame.statusFrameTitle)).toBeInTheDocument();
    expect(warnings).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ reason: 'load-error' }));
    const pending = stubPendingFetch();
    shadowView(frame).getByRole('button', { name: enFrame.retryLabel }).click();
    expect(frame.shadowRoot!.querySelector('iframe, img')).toBeNull();
    shadowView(frame).getByRole('button', { name: enFrame.closeLabel }).click();
    expect(pending[0].signal.aborted).toBe(true);
    expect(frame.shadowRoot!.childElementCount).toBe(0);
  });

  it('aborts the sole pending warmup when the popover closes with Escape', async () => {
    await installWidget();
    invalidateRegionalAvailability(window);
    const pending = stubPendingFetch();
    document.querySelector<HTMLElement>('dao-term')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pending[0].signal.aborted).toBe(true);
    expect(warmedEmbedFrame()).toBeNull();
  });

  it('skips the warmed iframe if its popover was removed during the probe', async () => {
    await installWidget();
    invalidateRegionalAvailability(window);
    const pending = stubPendingFetch();
    document.querySelector<HTMLElement>('dao-term')!.click();
    const warm = warmedEmbedFrame()!;
    document.querySelector('dao-term-popover')!.remove();
    pending[0].respond(new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'available' } }));
    await vi.waitFor(() => expect(warm.isConnected).toBe(false));
    expect(warm.shadowRoot!.querySelector('iframe')).toBeNull();
  });

  it('supports a bounded per-load ready timeout for diagnostic consumers', async () => {
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const clock = createVirtualTimers();
    const frame = trustedModalFrame(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
      clock,
      { readyTimeoutMs: 1_500 },
    );
    document.body.append(frame);
    await findDetailIframe(frame);

    clock.advance(1_499);
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.loadingLabel);

    clock.advance(1);
    expect(shadowView(frame).getByRole('status')).toHaveTextContent(enFrame.fallbackTitle);
  });

  it.each([
    '/embed/not-found',
    '/embed/error',
    '/workshop/embed/not-found',
    '/workshop/embed/error',
  ])('closes the %s route from a transparent host click surface', async (path) => {
    const { term, frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: {
        source: 'daoyuan-embed',
        version: 1,
        type: 'route-change',
        payload: { path },
      },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    shadowView(frame).getByRole('button', { name: 'Close DaoYuan content frame' }).click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it.each(['button', 'dialog'] as const)('closes the fallback through its %s and restores term focus', async (role) => {
    // Load failures warn once with their diagnostic facts.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { term, frame, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));
    shadowView(frame).getByRole(role, role === 'button' ? { name: enFrame.closeLabel } : {}).click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('renders a compact popover without record thumbnails', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;
    const view = within(popoverRoot as unknown as HTMLElement);
    expect(view.getByRole('dialog', { name: '林雪' })).toHaveTextContent('广寒宫圣女');
    expect(view.queryByRole('img')).toBeNull();
    expect(view.queryByRole('link')).toBeNull();
    expect(view.getByRole('button', { name: exploreLore })).toBeVisible();
  });

  it('warms a hidden embed frame after opening a popover without showing the modal yet', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();

    const frame = warmedEmbedFrame();
    expect(frame?.getAttribute('src')).toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
    expect(document.querySelector('dao-term-popover')).not.toBeNull();
  });

  it('keeps a ready prewarmed iframe hidden until the user opens its modal', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    const frame = warmedEmbedFrame()!;
    const iframe = await findDetailIframe(frame);
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(iframe.getAttribute('aria-hidden')).toBe('true');
    expect(iframe.hasAttribute('inert')).toBe(true);
    expect(iframe.hidden).toBe(false);

    popoverView().getByRole('button', { name: exploreLore })
      .click();

    expect(iframe.getAttribute('aria-hidden')).toBeNull();
    expect(iframe.hasAttribute('inert')).toBe(false);
    expect(iframe.hidden).toBe(false);
  });

  it('promotes the warmed embed frame with current host copy without replacing its iframe', async () => {
    const previousLanguage = document.documentElement.lang;
    document.documentElement.lang = 'en';
    try {
      await installWidget();

      document.querySelector<HTMLElement>('dao-term')!.click();
      const frame = warmedEmbedFrame()!;
      const iframe = await findDetailIframe(frame);

      document.documentElement.lang = 'zh';
      popoverView().getByRole('button', { name: exploreLore }).click();

      expect(document.querySelectorAll('dao-modal-frame')).toHaveLength(1);
      expect(document.querySelector('dao-modal-frame')).toBe(frame);
      expect(frame).not.toHaveAttribute('inert');
      expect(shadowView(frame).getByRole('dialog', { name: zhFrame.frameLabel })).toBeInTheDocument();
      expect(shadowView(frame).getByTitle('道渊内容窗口')).toBe(iframe);
    } finally {
      document.documentElement.lang = previousLanguage;
    }
  });

  it('clears a mismatched warmed frame when opening a different embed', async () => {
    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();
    const warmed = warmedEmbedFrame();
    expect(warmed?.getAttribute('src')).toBe(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
    );

    // Force a src mismatch so consume fails; open must discard the orphan warm frame
    // instead of leaving an opacity-0 iframe in document.body.
    warmed!.setAttribute('src', 'https://daoyuan.mayuworld.com/embed/v52/characters/stale');
    popoverView().getByRole('button', { name: exploreLore })
      .click();

    expect(document.querySelectorAll('dao-modal-frame')).toHaveLength(1);
    const openFrame = document.querySelector('dao-modal-frame');
    expect(openFrame).not.toHaveAttribute('inert');
    expect(openFrame?.getAttribute('src')).toBe(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
    );
  });

  it('does not warm unsafe embed documents', async () => {
    const unsafeIndex = termIndexWithRecord({
      embedHref: 'data:text/html,<script>alert(2)</script>',
    });
    serveTermIndex(unsafeIndex);

    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();

    expect(popoverView().queryByRole('button', { name: exploreLore })).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();
  });

  it('skips hidden embed warmup when Data Saver is enabled', async () => {
    const restoreConnection = overrideNavigatorConnection({ saveData: true });
    try {
      await installWidget();

      document.querySelector<HTMLElement>('dao-term')!.click();

      expect(warmedEmbedFrame()).toBeNull();
    } finally {
      restoreConnection();
    }
  });

  it('does not render unsafe links or embed documents', async () => {
    const unsafeIndex = termIndexWithRecord({
      href: 'javascript:alert(1)',
      embedHref: 'data:text/html,<script>alert(2)</script>',
    });
    serveTermIndex(unsafeIndex);

    await installWidget();

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;

    expect(popoverRoot.querySelector('a[href]')).toBeNull();
    expect(popoverView().queryByRole('button', { name: exploreLore })).toBeNull();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('gives each term its own styles where the browser shares no stylesheet', async () => {
    await installWidget();
    const term = document.querySelector<HTMLElement>('dao-term')!;
    expect(term.shadowRoot!.querySelectorAll('style')).toHaveLength(1);
  });

  it('restores focus to the activating term when a popover closes with Escape', async () => {
    await installWidget();

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.click();

    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    shadowView(popover).getByRole('button', { name: exploreLore }).focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(document.querySelector('dao-term-popover')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('only closes modal frames for valid close messages from the embedded iframe origin and source', async () => {
    const { term, frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);
    const closeMessage = { source: 'daoyuan-embed', version: 1, type: 'close' };

    window.dispatchEvent(new MessageEvent('message', {
      data: closeMessage,
      origin: 'https://evil.example',
      source: iframeWindow,
    }));
    expect(document.querySelector('dao-modal-frame')).toBe(frame);

    window.dispatchEvent(new MessageEvent('message', {
      data: closeMessage,
      origin: 'https://daoyuan.mayuworld.com',
      source: window,
    }));
    expect(document.querySelector('dao-modal-frame')).toBe(frame);

    window.dispatchEvent(new MessageEvent('message', {
      data: closeMessage,
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));
    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });
});

describe('DaoYuanTermWidget unsupported browser handling', () => {
  afterEach(() => {
    window.DaoYuanTermWidget?.uninstall();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects install without mutating host DOM when custom elements are unavailable', async () => {
    vi.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    const hostMarkup = document.body.innerHTML;
    serveTermIndex(termIndex);
    vi.stubGlobal('customElements', undefined);

    try {
      await expect(import('./runtime')).resolves.toBeDefined();
      // A plain Error whose message is the integrator-facing contract of install().
      await expect(installWidget()).rejects.toThrow('DaoYuanTermWidget is not supported');

      expect(document.body.innerHTML).toBe(hostMarkup);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
