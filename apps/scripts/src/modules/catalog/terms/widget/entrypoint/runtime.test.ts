import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  type ScanRules,
} from '../highlighting/scan-rules';
import type { TermIndex, TermRecord } from '@daoyuan/catalog/terms/index';
import {
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import { createWorkshopEntryIndexV1 } from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import { decodeExternalAuthHostCapability } from '@daoyuan/auth/contracts';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@/modules/workshop/tavern/runtime/entry-index-state';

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

async function flushObserverMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

function rectAt(left: number, top = 16): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + 40,
    bottom: top + 20,
    width: 40,
    height: 20,
    toJSON: () => ({}),
  } as DOMRect;
}

function rectWithSize(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function stubFetch(fetchMock: typeof fetch): void {
  vi.stubGlobal('fetch', fetchMock);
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
  return document.querySelector<HTMLElement>('dao-modal-frame[data-frame-warming="true"]');
}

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

async function installAndOpenModal(): Promise<{
  term: HTMLElement;
  frame: HTMLElement;
  iframe: HTMLIFrameElement;
}> {
  await window.DaoYuanTermWidget.install({
    root: document.body,
    version: 'v52',
    scanRules: messageBodyScanRules(),
    origin: 'https://daoyuan.mayuworld.com',
  });

  const term = document.querySelector<HTMLElement>('dao-term')!;
  term.click();
  document.querySelector<HTMLElement>('dao-term-popover')!
    .shadowRoot!
    .querySelector<HTMLButtonElement>('[data-open-embed]')!
    .click();

  const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
  const iframe = frame.shadowRoot!.querySelector<HTMLIFrameElement>('iframe')!;
  return { term, frame, iframe };
}

describe('DaoYuanTermWidget browser API', () => {
  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);
    await import('./runtime');
  });

  afterEach(() => {
    window.DaoYuanTermWidget?.uninstall();
    document.body.replaceChildren();
    Reflect.deleteProperty(window, '__TAURITAVERN__');
    Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('installs, loads the index, and highlights configured message nodes', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(instance.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith(
      'https://daoyuan.mayuworld.com/scripts/prod/latest/term-index/v52.json',
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('installs Wiki highlighting without waiting for a pending Workshop entry snapshot', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪遇见雪女</div></main>';
    let resolveWorkshop!: (value: unknown) => void;
    publishWorkshopApi(vi.fn(() => new Promise((resolve) => {
      resolveWorkshop = resolve;
    })));

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪']);

    resolveWorkshop(workshopEntrySnapshot(1, '雪女'));
    await flushObserverMicrotasks();

    expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪', '雪女']);
  });

  it('accepts an empty Workshop snapshot without rebuilding the active Wiki presentation', async () => {
    let resolveWorkshop!: (value: unknown) => void;
    publishWorkshopApi(vi.fn(() => new Promise((resolve) => {
      resolveWorkshop = resolve;
    })));

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector<HTMLElement>('dao-term-popover')?.shadowRoot
      ?.querySelector('[role="dialog"]')?.textContent).toContain('广寒宫圣女');

    resolveWorkshop(emptyWorkshopEntrySnapshot(1));
    await flushObserverMicrotasks();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')?.shadowRoot;
    expect(popoverRoot?.querySelector('[role="dialog"]')?.textContent).toContain('广寒宫圣女');
    popoverRoot?.querySelector<HTMLButtonElement>('button[aria-label="窥探天道"]')?.click();
    expect(document.querySelector('dao-modal-frame')!.shadowRoot!
      .querySelector('iframe')?.getAttribute('src')).toBe(
        'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
      );
  });

  it('prefers an installed Workshop homonym while preserving Wiki as an alternative', async () => {
    publishWorkshopApi(vi.fn(async () => workshopEntrySnapshot(1, '林雪')));

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    await flushObserverMicrotasks();

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.click();
    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    const dialog = popoverRoot.querySelector<HTMLElement>('[role="dialog"][aria-label="林雪"]');
    expect(dialog?.textContent).toContain('Workshop · 角色');
    const attribution = dialog?.querySelector('cite');
    expect(attribution?.textContent).toBe('——「雪境奇谭」');
    const alternatives = Array.from(
      popoverRoot.querySelectorAll<HTMLButtonElement>('button[aria-current]'),
    ).map((button) => button.textContent?.replace(/\s+/g, '') ?? '');
    expect(alternatives).toEqual(['林雪Workshop·角色', '林雪角色']);

    popoverRoot.querySelector<HTMLButtonElement>('button[aria-label="窥探天道"]')!.click();
    expect(document.querySelector('dao-modal-frame')!.shadowRoot!
      .querySelector('iframe')?.getAttribute('src')).toBe(
        `https://daoyuan.mayuworld.com/workshop/embed/packages/${encodeURIComponent(workshopPackageId)}`
        + `/releases/1.2.3/entries/${workshopCharacterEntryId}?theme=dark`,
      );
  });

  it('keeps the current surfaces for the same revision and closes mutable surfaces before replacement', async () => {
    const getEntry = vi.fn()
      .mockResolvedValueOnce(workshopEntrySnapshot(1, '林雪'))
      .mockResolvedValueOnce(workshopEntrySnapshot(1, '林雪'))
      .mockResolvedValueOnce(workshopEntrySnapshot(
        2,
        '林雪',
        replacementWorkshopCharacterEntryId,
      ));
    publishWorkshopApi(getEntry);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    await flushObserverMicrotasks();

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector<HTMLElement>('dao-term-popover')?.shadowRoot
      ?.querySelector('[role="dialog"]')?.textContent).toContain('Workshop · 角色');

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await flushObserverMicrotasks();

    expect(document.querySelector<HTMLElement>('dao-term-popover')?.shadowRoot
      ?.querySelector('[role="dialog"]')?.textContent).toContain('Workshop · 角色');

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await flushObserverMicrotasks();

    expect(document.querySelector('dao-term-popover')).toBeNull();
    document.querySelector<HTMLElement>('dao-term')!.click();
    document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!
      .querySelector<HTMLButtonElement>('button[aria-label="窥探天道"]')!
      .click();
    expect(document.querySelector('dao-modal-frame')!.shadowRoot!
      .querySelector('iframe')?.getAttribute('src')).toBe(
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

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    await flushObserverMicrotasks();
    expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪', '雪女']);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await flushObserverMicrotasks();

    expect(Array.from(document.querySelectorAll('dao-term')).map((term) => term.textContent))
      .toEqual(['林雪']);
  });

  it('rejects unknown future term index schemas before mutating the host DOM', async () => {
    stubFetch(vi.fn(async () => new Response(JSON.stringify({
      schemaVersion: 4,
      data: termIndex,
    }), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await expect(window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    })).rejects.toThrow('Failed to decode DaoYuan term index (schemaVersion: 4).');

    expect(document.querySelector('dao-term')).toBeNull();
  });

  it('self-heals missing registry/kind attrs on kept terms during refresh', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const term = document.querySelector<HTMLElement>('dao-term');
    expect(term?.textContent).toBe('林雪');
    expect(term?.getAttribute('data-dao-registry-key')).toBeTruthy();
    expect(term?.getAttribute('data-term-kind')).toBe('character');

    // Simulate enrichment stripped after a successful apply (kept node).
    term?.removeAttribute('data-dao-registry-key');
    term?.removeAttribute('data-term-kind');
    expect(term?.hasAttribute('data-dao-registry-key')).toBe(false);

    // Keep-only reprocess (root already matches) must re-stamp via self-heal.
    instance.refresh();

    expect(document.querySelector('dao-term')).toBe(term);
    expect(term?.getAttribute('data-dao-registry-key')).toBeTruthy();
    expect(term?.getAttribute('data-term-kind')).toBe('character');
  });

  it('marks highlighted terms with their record kind for site-matched link styling', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪提到境界体系</div></main>';
    const mixedIndex = termIndexWithRecords([
      termIndex.records[0],
      {
        id: 'lore:境界体系:10-境界',
        kind: 'lore',
        title: '境界体系',
        terms: ['境界体系'],
        summary: '境界体系 · 修炼层次',
        href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        category: '境界体系',
        priority: 20,
      },
    ]);
    stubFetch(vi.fn(async () => new Response(JSON.stringify(mixedIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));
    const kindByText = new Map(terms.map((term) => [term.textContent, term.getAttribute('data-term-kind')]));

    expect(kindByText.get('林雪')).toBe('character');
    expect(kindByText.get('境界体系')).toBe('lore');
  });

  it('keeps host text color for character and lore term links', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪提到境界体系</div></main>';
    const mixedIndex = termIndexWithRecords([
      termIndex.records[0],
      {
        id: 'lore:境界体系:10-境界',
        kind: 'lore',
        title: '境界体系',
        terms: ['境界体系'],
        summary: '境界体系 · 修炼层次',
        href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        category: '境界体系',
        priority: 20,
      },
    ]);
    stubFetch(vi.fn(async () => new Response(JSON.stringify(mixedIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));

    expect(new Set(terms.map((term) => term.getAttribute('data-term-kind')))).toEqual(new Set(['character', 'lore']));
    for (const term of terms) {
      const styleText = term.shadowRoot?.querySelector('style')?.textContent ?? '';
      expect(styleText).not.toContain('--dao-term-character-color');
      expect(styleText).not.toContain('--dao-term-lore-color');
      expect(styleText).not.toContain('--dao-term-color');
      expect(styleText).not.toContain('--dao-term-hover-color');
      expect(styleText).not.toMatch(/^\s*color:/m);
    }
  });

  it('does not render shadow whitespace around inline term labels', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const term = document.querySelector<HTMLElement>('dao-term')!;
    const directShadowText = Array.from(term.shadowRoot!.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent);

    expect(directShadowText).toEqual([]);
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
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('times out a stalled index request and allows auto-install to retry', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const timeoutController = new AbortController();
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeoutController.signal);
    stubFetch(vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error('Expected the term index request to include an AbortSignal.'));
        return;
      }
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })) as typeof fetch);

    const stalledInstall = widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(timeoutSpy).toHaveBeenCalledWith(20_000);
    timeoutController.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    await expect(stalledInstall).resolves.toBeUndefined();

    stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    const retriedInstall = await widgetApi().autoInstall({
      root: document.body,
      origin: 'http://127.0.0.1:3000',
    });

    expect(retriedInstall?.id).toMatch(/^dao-widget-/);
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('falls back to AbortController when AbortSignal.timeout is unavailable', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main id="chat">
        <div class="mes" mesid="2" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true,
      value: undefined,
    });

    try {
      stubFetch(vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error('Expected the fallback to include an AbortSignal.'));
          return;
        }
        signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        }, { once: true });
      })) as typeof fetch);

      const stalledInstall = widgetApi().autoInstall({
        root: document.body,
        origin: 'http://127.0.0.1:3000',
      });

      await vi.advanceTimersByTimeAsync(20_000);
      await expect(stalledInstall).resolves.toBeUndefined();

      stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndex), {
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch);

      const retriedInstall = await widgetApi().autoInstall({
        root: document.body,
        origin: 'http://127.0.0.1:3000',
      });

      expect(retriedInstall?.id).toMatch(/^dao-widget-/);
      expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      if (timeoutDescriptor) {
        Object.defineProperty(AbortSignal, 'timeout', timeoutDescriptor);
      } else {
        Reflect.deleteProperty(AbortSignal, 'timeout');
      }
    }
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
      tavern_events: {
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
        GENERATION_STARTED: 'generation_started',
        GENERATION_ENDED: 'generation_ended',
        GENERATION_STOPPED: 'generation_stopped',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_SWIPED: 'message_swiped',
        MORE_MESSAGES_LOADED: 'more_messages_loaded',
      },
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
    await flushObserverMicrotasks();

    expect(reused?.id).toBe(first?.id);
    expect(subscriptions).toHaveLength(initialSubscriptions.length);
    expect(initialSubscriptions.every(({ stop }) => stop.mock.calls.length === 0)).toBe(true);
    expect(document.querySelector('#chat dao-term')?.textContent).toBe('林雪');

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
    await flushObserverMicrotasks();

    expect(document.querySelector('#chat dao-term')?.textContent).toBe('林雪');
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
    instance?.refresh();
    await flushObserverMicrotasks();

    expect(document.querySelector('#assistant dao-term')?.textContent).toBe('林雪');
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
      tavern_events: {
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
        GENERATION_STARTED: 'generation_started',
        GENERATION_ENDED: 'generation_ended',
        GENERATION_STOPPED: 'generation_stopped',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_SWIPED: 'message_swiped',
        MORE_MESSAGES_LOADED: 'more_messages_loaded',
      },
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
      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        scanRules: tavernMessageBodyScanRules('#chat > .mes .mes_text'),
        origin: 'https://daoyuan.mayuworld.com',
        tavernBridge,
      });

      // Token schedules after-dom; subsequent message_updated forces a real apply write.
      listeners.get('stream_token_received')?.();
      document.querySelector('#message-1 .mes_text')!.textContent = '提到林雪说了很久';
      listeners.get('message_updated')?.(1);
      await flushObserverMicrotasks();

      expect(document.querySelector('#message-1 dao-term')?.textContent).toBe('林雪');
      // Warm/open path still uses sealed allowlist iframe attrs.
      document.querySelector<HTMLElement>('dao-term')!.click();
      const warm = warmedEmbedFrame();
      expect(warm?.hasAttribute('inert')).toBe(true);
      const iframe = warm?.shadowRoot?.querySelector('iframe');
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

  it('withDomWrite drains pending MutationObserver records into handleMutations', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="m1" class="mes" mesid="1" is_user="false" is_system="false">
          <div class="mes_text">林雪出现</div>
        </div>
      </main>
    `;

    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: tavernMessageBodyScanRules('#chat > .mes .mes_text'),
      origin: 'https://daoyuan.mayuworld.com',
    });
    expect(document.querySelector('#m1 dao-term')?.textContent).toBe('林雪');

    const chat = document.querySelector('#chat')!;
    const m2 = document.createElement('div');
    m2.id = 'm2';
    m2.className = 'mes';
    m2.setAttribute('mesid', '2');
    m2.setAttribute('is_user', 'false');
    m2.setAttribute('is_system', 'false');
    m2.innerHTML = '<div class="mes_text">又见林雪</div>';

    // Inject a synthetic pending mutation during takeRecords (withDomWrite drain).
    // m2 is not present when refreshAll collects roots — only drain can discover it.
    const originalTakeRecords = MutationObserver.prototype.takeRecords;
    MutationObserver.prototype.takeRecords = function takeRecordsWithSynthetic(
      this: MutationObserver,
    ) {
      const real = originalTakeRecords.call(this);
      if (!m2.isConnected) {
        chat.append(m2);
      }
      const synthetic = {
        type: 'childList',
        target: chat,
        addedNodes: [m2] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
        previousSibling: null,
        nextSibling: null,
        attributeName: null,
        attributeNamespace: null,
        oldValue: null,
      } as MutationRecord;
      return [...real, synthetic];
    };

    try {
      // Force an apply write path so withDomWrite runs takeRecords drain.
      document.querySelector('#m1 .mes_text')!.textContent = '林雪更新了';
      instance.refresh();
      await flushObserverMicrotasks();

      expect(document.querySelector('#m2 dao-term')?.textContent).toBe('林雪');
    } finally {
      MutationObserver.prototype.takeRecords = originalTakeRecords;
    }
  });

  it('clears prior warm frame when remounting via mount path onto a term without trusted embed', async () => {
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
    stubFetch(vi.fn(async () => new Response(JSON.stringify(dualIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);
    document.body.innerHTML = '<main><div class="mes_text">林雪与无嵌</div></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));
    const lin = terms.find((el) => el.textContent === '林雪');
    const bare = terms.find((el) => el.textContent === '无嵌');
    expect(lin).toBeTruthy();
    expect(bare).toBeTruthy();

    const closeEvents: Event[] = [];
    const onClose = (event: Event) => {
      closeEvents.push(event);
    };
    document.addEventListener('dao-term-popover-close', onClose);

    try {
      // Term A: trusted embed → warm frame present.
      lin!.click();
      expect(warmedEmbedFrame()?.getAttribute('src')).toContain('%E6%9E%97%E9%9B%AA');
      expect(document.querySelector('dao-term-popover')).not.toBeNull();

      // Term B: no safe embed. Real mount path calls removeMountedTermPopovers
      // (close-dispatch before detach → onClose clear warm) then openTermPopover
      // else-clears when trusted primary is absent.
      bare!.click();

      expect(closeEvents.length).toBeGreaterThanOrEqual(1);
      expect(document.querySelector('dao-term-popover')).not.toBeNull();
      expect(
        document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]'),
      ).toBeNull();
      expect(warmedEmbedFrame()).toBeNull();
      expect(document.querySelectorAll('dao-modal-frame[data-frame-warming="true"]')).toHaveLength(0);
    } finally {
      document.removeEventListener('dao-term-popover-close', onClose);
    }
  });

  it('open-path else clears orphan warm when opening a term without trusted embed after bare remove', async () => {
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
    stubFetch(vi.fn(async () => new Response(JSON.stringify(dualIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);
    document.body.innerHTML = '<main><div class="mes_text">林雪与无嵌</div></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));
    const lin = terms.find((el) => el.textContent === '林雪');
    const bare = terms.find((el) => el.textContent === '无嵌');
    expect(lin).toBeTruthy();
    expect(bare).toBeTruthy();

    // Warm term A.
    lin!.click();
    expect(warmedEmbedFrame()).not.toBeNull();

    // Bare remove skips close/onClose — warm frame intentionally orphaned.
    document.querySelector('dao-term-popover')?.remove();
    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(warmedEmbedFrame()).not.toBeNull();

    // Open term B with no trusted embed. removeMountedTermPopovers finds nothing
    // (popover already gone), so only open-path else clearWarmedEmbedFrame can clean up.
    bare!.click();

    expect(document.querySelector('dao-term-popover')).not.toBeNull();
    expect(
      document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]'),
    ).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();
    expect(document.querySelectorAll('dao-modal-frame[data-frame-warming="true"]')).toHaveLength(0);
  });

  it('does not permanently seal hostile install origins into the embed allowlist', async () => {
    const hostileIndex = termIndexWithRecord({
      embedHref: 'https://evil.example/embed/v52/characters/x',
      href: 'https://evil.example/v52/characters/x',
    });
    hostileIndex.appOrigin = 'https://evil.example';
    hostileIndex.canonicalOrigin = 'https://evil.example';
    stubFetch(vi.fn(async () => new Response(JSON.stringify(hostileIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://evil.example',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]')).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();

    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);
    frame.setAttribute('src', 'https://evil.example/pwn');
    await flushObserverMicrotasks();
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    frame.remove();

    window.DaoYuanTermWidget.uninstall();

    // After full uninstall the seal is cleared; product install must still work.
    stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(warmedEmbedFrame()?.getAttribute('src')).toContain('daoyuan.mayuworld.com');
  });

  it('rejects poisoned index appOrigin for embeds while keeping product allowlist', async () => {
    const poisoned = termIndexWithRecord({
      embedHref: 'https://evil.example/embed/v52/characters/x',
      href: 'https://evil.example/v52/characters/x',
    });
    // Index claims attacker as appOrigin.
    poisoned.appOrigin = 'https://evil.example';
    poisoned.canonicalOrigin = 'https://evil.example';
    stubFetch(vi.fn(async () => new Response(JSON.stringify(poisoned), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://cdn.daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]')).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();

    // Forged attribute src on a frame must not load under sealed allowlist.
    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);
    frame.setAttribute('src', 'https://evil.example/pwn');
    await flushObserverMicrotasks();
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    frame.remove();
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
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const stop = vi.fn();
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
        return { stop };
      }),
      retrieveDisplayedMessage: vi.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
      getChatMessages: vi.fn((messageId: number, options: { role?: string; hide_state?: string }) => (
        options.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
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
    expect(tavernBridge.getChatMessages).toHaveBeenCalledWith(2, { role: 'assistant', hide_state: 'unhidden' });
    expect(tavernBridge.eventOn).toHaveBeenCalledWith('character_message_rendered', expect.any(Function));
    expect(tavernBridge.eventOn).toHaveBeenCalledWith('message_updated', expect.any(Function));
    expect(tavernBridge.eventOn).toHaveBeenCalledWith('message_swiped', expect.any(Function));
    expect(tavernBridge.eventOn).toHaveBeenCalledWith('more_messages_loaded', expect.any(Function));
    expect(tavernBridge.eventOn).toHaveBeenCalledWith('stream_token_received', expect.any(Function));
  });

  it('falls back to broad Tavern Helper lookups when the filtered query returns empty', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <div id="message-4" class="mes" mesid="4" is_user="false" is_system="false">
          <div class="mes_text">用户消息也提到林雪</div>
        </div>
        <div id="message-5" class="mes" mesid="5" is_user="false" is_system="false">
          <div class="mes_text">AI 回复提到林雪来到广寒宫</div>
        </div>
      </main>
    `;
    const tavernBridge = {
      getChatMessages: vi.fn((messageId: number, options?: { role?: string; hide_state?: string }) => {
        if (options?.role === 'assistant' && options.hide_state === 'unhidden') {
          return [];
        }
        if (options?.role === 'all' && messageId === 5) {
          return [{ message_id: 5, role: 'assistant', is_hidden: false }];
        }
        if (options?.role === 'all' && messageId === 4) {
          return [{ message_id: 4, role: 'user', is_hidden: false }];
        }
        return [];
      }),
    };

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: tavernMessageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
      tavernBridge,
    } as never);

    expect(document.querySelector('#message-4 dao-term')).toBeNull();
    expect(document.querySelector('#message-5 dao-term')?.textContent).toBe('林雪');
    expect(tavernBridge.getChatMessages).toHaveBeenCalledWith(5, { role: 'assistant', hide_state: 'unhidden' });
    expect(tavernBridge.getChatMessages).toHaveBeenCalledWith(5, { role: 'all' });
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
      getChatMessages: vi.fn((messageId: number, options: { role?: string; hide_state?: string }) => (
        options.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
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
    await flushObserverMicrotasks();

    expect(document.querySelector('#message-1 dao-term')).toBeNull();
    expect(document.querySelector('#message-2 dao-term')?.textContent).toBe('林雪');
  });

  it('highlights matching text appended inside an already processed message root', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector('.mes_text')!.append(document.createTextNode('，林雪回头'));
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('does not let self-generated highlight mutations defeat maxMatchesPerRoot', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现，林雪又出现</div></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
      maxMatchesPerRoot: 1,
    });
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    document.querySelector('.mes_text')!.append(document.createTextNode('，林雪回头'));
    await flushObserverMicrotasks();

    // Message-level match budget is a hard cap across reconciles, not a per-pass allowance.
    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('ignores widget-owned transient UI mutations for broad root installs', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现，林雪又出现</div></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: rootScanRules('body'),
      origin: 'https://daoyuan.mayuworld.com',
      maxMatchesPerRoot: 1,
    });
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('refreshes only affected configured roots after external mutations', async () => {
    document.body.innerHTML = `
      <main>
        <div id="changed" class="mes_text">没有术语</div>
        <div id="unchanged" class="mes_text">也没有术语</div>
      </main>
    `;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector('#changed')!.append(document.createTextNode('，林雪出现'));
    await flushObserverMicrotasks();

    expect(document.querySelector('#changed dao-term')?.textContent).toBe('林雪');
    expect(document.querySelector('#unchanged dao-term')).toBeNull();
  });

  it('highlights configured message roots inside appended wrapper subtrees', async () => {
    document.body.innerHTML = '<main id="messages"></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const wrapper = document.createElement('div');
    wrapper.className = 'mes';
    wrapper.innerHTML = '<div class="mes_text">林雪出现</div>';
    document.querySelector('#messages')!.append(wrapper);
    await flushObserverMicrotasks();

    expect(wrapper.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('uninstall unwraps highlights, makes stale refresh inert, and allows reinstall', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    const message = document.querySelector<HTMLElement>('.mes_text')!;

    expect(message.querySelectorAll('dao-term')).toHaveLength(1);

    instance.uninstall();

    expect(message.querySelector('dao-term')).toBeNull();
    expect(message.textContent).toBe('林雪出现');
    expect(message.hasAttribute('data-daoyuan-term-processed')).toBe(false);

    message.append(document.createTextNode('，林雪再现'));
    instance.refresh();

    expect(message.querySelector('dao-term')).toBeNull();

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(message.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('uninstall removes transient UI owned by that instance', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    instance.uninstall();

    expect(document.querySelector('dao-term-popover')).toBeNull();

    const nextInstance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(document.querySelector('dao-modal-frame')).not.toBeNull();

    nextInstance.uninstall();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('rolls back failed installs before a later valid install', async () => {
    await expect(window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: {
        roots: [
          {
            match: { type: 'selector', value: '[' },
            eligibility: 'any',
          },
        ],
        skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
      },
      origin: 'https://daoyuan.mayuworld.com',
    })).rejects.toThrow();

    expect(document.querySelector('dao-term')).toBeNull();
    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(document.querySelector('dao-modal-frame')).toBeNull();

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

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
    stubFetch(vi.fn(async () => new Response(JSON.stringify(indexes.shift()), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.querySelector('#first')!,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    await window.DaoYuanTermWidget.install({
      root: document.querySelector('#second')!,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('#first dao-term')!.click();
    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(document.querySelector('dao-modal-frame')!.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/first-linxue?theme=dark');
  });

  it('opens a popover and then an iframe overlay from a term click', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
    expect(frame.shadowRoot!.querySelector('.toolbar')).toBeNull();
    expect(frame.shadowRoot!.querySelector('.c-dao-modal-frame__dialog > iframe')).not.toBeNull();
    expect(frame.shadowRoot!.querySelector('[data-close]')).toBeNull();
  });

  it('carries the resolved host theme on mounted popovers and syncs live changes', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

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

  it('switches duplicate term alternatives before opening the selected embed', async () => {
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

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector('[data-term-popover-title]')?.textContent).toBe('东极青木域');
    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('地点');
    expect(Array.from(popoverRoot.querySelectorAll('.c-term-popover__related-kind'))
      .map((element) => element.textContent)).toEqual(['地点', '角色']);

    popoverRoot
      .querySelector<HTMLButtonElement>('[data-alternative-id="character:苏琉璃"]')!
      .click();
    expect(popoverRoot.querySelector('[data-term-popover-title]')?.textContent).toBe('苏琉璃');
    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('角色');

    popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]')!.click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83?theme=dark');
  });

  it('does not close the embed frame when the overlay receives a synthetic click', async () => {
    const { frame } = await installAndOpenModal();
    const overlay = frame.shadowRoot!.querySelector<HTMLElement>('.c-dao-modal-frame__overlay')!;

    overlay.click();

    expect(document.querySelector('dao-modal-frame')).toBe(frame);
  });

  it('rebases canonical record links to the app origin from the term index', async () => {
    stubFetch(vi.fn(async () => new Response(JSON.stringify({
      ...termIndex,
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
    }), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://cdn.daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector('a[href]')).toBeNull();

    popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]')!.click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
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
    const dialog = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-dialog]');
    const loading = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-loading]');
    const loadingLabel = frame.shadowRoot!
      .querySelector<HTMLElement>('.c-dao-modal-frame__loading-label');
    const loadingClose = frame.shadowRoot!
      .querySelector<HTMLButtonElement>('[data-frame-loading-close]');
    const closeSurface = frame.shadowRoot!
      .querySelector<HTMLButtonElement>('[data-frame-close-surface-button]');

    expect(frame.getAttribute('data-frame-ready')).toBeNull();
    expect(dialog?.getAttribute('aria-busy')).toBe('true');
    expect(iframe.getAttribute('aria-hidden')).toBe('true');
    expect(iframe.getAttribute('tabindex')).toBe('-1');
    expect(iframe.hasAttribute('inert')).toBe(true);
    expect(iframe.hidden).toBe(false);
    expect(loading).not.toBeNull();
    expect(loading?.getAttribute('aria-hidden')).toBeNull();
    expect(loading?.hidden).toBe(false);
    expect(loadingLabel?.textContent).toBe('正在加载道渊内容…');
    expect(loadingClose?.textContent).toBe('关闭');
    expect(dialog?.getAttribute('aria-label')).toBe('道渊内容窗口');
    expect(iframe.title).toBe('道渊内容窗口');
    expect(closeSurface?.getAttribute('aria-label')).toBe('关闭道渊内容窗口');
    expect(closeSurface?.hidden).toBe(true);

    frame.setAttribute('lang', 'en-US');
    expect(dialog?.getAttribute('aria-label')).toBe('DaoYuan content frame');
    expect(iframe.title).toBe('DaoYuan content frame');
    expect(closeSurface?.getAttribute('aria-label')).toBe('Close DaoYuan content frame');
    frame.removeAttribute('lang');

    iframe.dispatchEvent(new Event('load'));
    expect(frame.getAttribute('data-frame-ready')).toBeNull();
    expect(dialog?.getAttribute('aria-busy')).toBe('true');

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://evil.example',
      source: iframeWindow,
    }));
    expect(frame.getAttribute('data-frame-ready')).toBeNull();

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://daoyuan.mayuworld.com',
      source: window,
    }));
    expect(frame.getAttribute('data-frame-ready')).toBeNull();

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(frame.getAttribute('data-frame-ready')).toBe('true');
    expect(dialog?.getAttribute('aria-busy')).toBe('false');
    expect(iframe.getAttribute('aria-hidden')).toBeNull();
    expect(iframe.getAttribute('tabindex')).toBeNull();
    expect(iframe.hasAttribute('inert')).toBe(false);
    expect(iframe.hidden).toBe(false);
    expect(loading?.getAttribute('aria-hidden')).toBe('true');
    expect(loading?.hidden).toBe(true);
    expect(closeSurface?.hidden).toBe(true);
  });

  it('renders a close button without full-page guidance when the iframe fails to load', async () => {
    const { frame, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));

    const fallback = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-fallback]');
    const diagnostics = fallback?.querySelector<HTMLElement>('[data-frame-diagnostics]');
    const statusFrame = diagnostics?.querySelector<HTMLIFrameElement>('iframe');
    const ipCheck = diagnostics?.querySelector<HTMLImageElement>('img');
    const link = fallback?.querySelector<HTMLAnchorElement>('a');
    const closeButton = fallback?.querySelector<HTMLButtonElement>('[data-frame-fallback-close]');

    expect(fallback).not.toBeNull();
    expect(frame.shadowRoot?.querySelector('.c-dao-modal-frame__iframe')).toBeNull();
    expect(frame.hasAttribute('fallback-href')).toBe(false);
    expect(fallback?.textContent).toContain('内容加载失败');
    expect(fallback?.textContent).not.toContain('请关闭面板，稍后再试。');
    expect(fallback?.textContent).toContain('WIKI 运行状态：');
    expect(fallback?.textContent).toContain('当前出口 IP：');
    expect(fallback?.querySelector('[data-frame-fallback-description]')).toBeNull();
    expect(link).toBeNull();
    expect(diagnostics).not.toBeNull();
    expect(
      Array.from(diagnostics?.children ?? []).map((element) => (
        element instanceof HTMLIFrameElement
          ? 'status-badge'
          : element instanceof HTMLImageElement
            ? 'ip-check'
            : element.textContent
      )),
    ).toEqual(['WIKI 运行状态：', 'status-badge', '当前出口 IP：', 'ip-check']);
    expect(statusFrame?.getAttribute('src')).toBe('https://status.daoyuan.mayuworld.com/badge?theme=light');
    expect(statusFrame?.getAttribute('width')).toBe('250');
    expect(statusFrame?.getAttribute('height')).toBe('30');
    expect(statusFrame?.getAttribute('frameborder')).toBe('0');
    expect(statusFrame?.getAttribute('scrolling')).toBe('no');
    expect(statusFrame?.getAttribute('style')).toContain('color-scheme: normal');
    expect(statusFrame?.getAttribute('sandbox')).not.toContain('allow-scripts');
    expect(ipCheck?.getAttribute('src')).toBe('https://check-ip.mayuworld.com');
    expect(ipCheck?.getAttribute('alt')).toBe('ip-check');
    expect(closeButton).not.toBeNull();
    expect(closeButton?.textContent).toBe('关闭');

    frame.setAttribute('lang', 'en-US');
    expect(diagnostics?.getAttribute('aria-label')).toBe('Service and network status');
    expect(statusFrame?.title).toBe('DaoYuan service status');
    expect(fallback?.textContent).toContain('WIKI status:');
    expect(fallback?.textContent).toContain('Current egress IP:');
  });

  it('shows the host fallback when the trusted iframe reports an application error', async () => {
    const { frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Wiki embed failed', '/embed/error')),
      origin: 'https://evil.example',
      source: iframeWindow,
    }));
    expect(frame.shadowRoot?.querySelector('[role="status"]')?.textContent)
      .toContain('正在加载道渊内容');

    window.dispatchEvent(new MessageEvent('message', {
      data: encodeDaoyuanEmbedMessage(createEmbedErrorMessage('Wiki embed failed', '/embed/error')),
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(frame.shadowRoot?.querySelector('[role="status"]')?.textContent)
      .toContain('内容加载失败');
  });

  it('renders a closeable fallback instead of an empty modal when no source is provided', () => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);

    expect(frame.getAttribute('data-frame-state')).toBe('fallback');
    expect(frame.getAttribute('data-frame-failure')).toBe('missing-source');
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    expect(frame.shadowRoot?.querySelector('[data-frame-diagnostics]')).toBeNull();

    const closeButton = frame.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-frame-fallback-close]');
    expect(closeButton).not.toBeNull();
    closeButton?.click();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('classifies an empty trusted-load request as missing instead of untrusted', () => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement & {
      loadTrusted(src: string): boolean;
    };

    expect(frame.loadTrusted('   ')).toBe(false);
    document.body.append(frame);

    expect(frame.getAttribute('data-frame-state')).toBe('fallback');
    expect(frame.getAttribute('data-frame-failure')).toBe('missing-source');
  });

  it('renders a complete English frame copy set only when explicitly requested', () => {
    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    document.body.append(frame);

    const fallbackBeforeLanguageChange = frame.shadowRoot
      ?.querySelector<HTMLElement>('[data-frame-fallback]');
    frame.setAttribute('lang', 'en-US');

    const fallback = frame.shadowRoot?.querySelector<HTMLElement>('[data-frame-fallback]');
    const closeButton = frame.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-frame-fallback-close]');

    expect(fallback).toBe(fallbackBeforeLanguageChange);
    expect(fallback?.textContent).toContain('Content could not load');
    expect(fallback?.textContent).not.toContain('Close this panel and try again later.');
    expect(closeButton?.textContent).toBe('Close');
  });

  it('renders a closeable fallback instead of an empty modal for rejected raw sources', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const frame = document.createElement('dao-modal-frame') as HTMLElement;
    frame.setAttribute('src', 'https://evil.example/embed');
    document.body.append(frame);

    expect(frame.getAttribute('data-frame-state')).toBe('fallback');
    expect(frame.getAttribute('data-frame-failure')).toBe('untrusted-source');
    expect(frame.shadowRoot?.querySelector('iframe')).toBeNull();
    expect(frame.shadowRoot?.querySelector('[data-frame-diagnostics]')).toBeNull();
    expect(frame.shadowRoot?.querySelector('[data-frame-fallback-close]')).not.toBeNull();

    frame.shadowRoot?.querySelector<HTMLElement>('[data-frame-dialog]')?.click();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('keeps the loading shell cancelable before the iframe reports ready', async () => {
    const { term, frame } = await installAndOpenModal();

    expect(frame.getAttribute('data-frame-state')).toBe('loading');
    frame.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-frame-loading-close]')
      ?.click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('turns a handshake timeout into a closeable fallback', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    vi.useFakeTimers();
    try {
      const frame = document.createElement('dao-modal-frame') as HTMLElement;
      frame.setAttribute(
        'src',
        'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
      );
      document.body.append(frame);

      vi.advanceTimersByTime(12_000);

      expect(frame.getAttribute('data-frame-state')).toBe('fallback');
      expect(frame.getAttribute('data-frame-failure')).toBe('load-timeout');
      expect(frame.shadowRoot?.querySelector('.c-dao-modal-frame__iframe')).toBeNull();
      expect(frame.shadowRoot?.querySelector('[data-frame-diagnostics]')).not.toBeNull();
      frame.shadowRoot
        ?.querySelector<HTMLButtonElement>('[data-frame-fallback-close]')
        ?.click();
      expect(document.querySelector('dao-modal-frame')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports a bounded per-load ready timeout for diagnostic consumers', () => {
    vi.useFakeTimers();
    try {
      const frame = document.createElement('dao-modal-frame') as HTMLElement & {
        loadTrusted(src: string, options?: { readyTimeoutMs?: number }): boolean;
      };
      expect(frame.loadTrusted(
        'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
        { readyTimeoutMs: 1_500 },
      )).toBe(true);
      document.body.append(frame);

      vi.advanceTimersByTime(1_499);
      expect(frame.getAttribute('data-frame-state')).toBe('loading');

      vi.advanceTimersByTime(1);
      expect(frame.getAttribute('data-frame-state')).toBe('fallback');
      expect(frame.getAttribute('data-frame-failure')).toBe('load-timeout');
    } finally {
      vi.useRealTimers();
    }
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

    expect(frame.getAttribute('data-frame-close-surface')).toBe('true');

    const closeSurface = frame.shadowRoot!
      .querySelector<HTMLButtonElement>('[data-frame-close-surface-button]')!;
    expect(closeSurface.hidden).toBe(false);

    closeSurface.click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('closes the modal frame when the host-side iframe fallback close button is clicked', async () => {
    const { term, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));
    document.querySelector<HTMLElement>('dao-modal-frame')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-frame-fallback-close]')!
      .click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('closes the modal frame when the host-side iframe fallback surface is clicked', async () => {
    const { term, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));
    document.querySelector<HTMLElement>('dao-modal-frame')!
      .shadowRoot!
      .querySelector<HTMLElement>('[data-frame-dialog]')!
      .click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
    expectDaoTermControlFocused(term);
  });

  it('renders a compact popover without record thumbnails', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;
    const thumbnail = popoverRoot.querySelector<HTMLImageElement>('[data-thumbnail]');
    const fullPageLink = popoverRoot.querySelector<HTMLAnchorElement>('[data-open-page]');
    const embedButton = popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]');

    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('角色');
    expect(popoverRoot.querySelector('[data-term-popover-title]')?.textContent).toBe('林雪');
    expect(popoverRoot.querySelector('[data-term-popover-summary]')?.textContent).toBe('广寒宫圣女');
    expect(thumbnail).toBeNull();
    expect(fullPageLink).toBeNull();
    expect(popoverRoot.querySelector('a[href]')).toBeNull();
    expect(embedButton?.getAttribute('aria-label')).toBe('窥探天道');
    expect(embedButton?.textContent?.trim()).toBe('窥探天道');
  });

  it('warms a hidden embed frame after opening a popover without showing the modal yet', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const frame = warmedEmbedFrame();
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('src')).toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark');
    expect(document.querySelector('dao-term-popover')).not.toBeNull();
  });

  it('keeps a ready prewarmed iframe hidden until the user opens its modal', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    const frame = warmedEmbedFrame();
    const iframe = frame?.shadowRoot?.querySelector<HTMLIFrameElement>('[data-frame-embed]');
    if (!frame || !iframe) throw new Error('Expected a warmed embed frame.');
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', version: 1, type: 'ready' },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(frame.getAttribute('data-frame-ready')).toBe('true');
    expect(iframe.getAttribute('aria-hidden')).toBe('true');
    expect(iframe.hasAttribute('inert')).toBe(true);
    expect(iframe.hidden).toBe(false);

    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(iframe.getAttribute('aria-hidden')).toBeNull();
    expect(iframe.hasAttribute('inert')).toBe(false);
    expect(iframe.hidden).toBe(false);
  });

  it('promotes the warmed embed frame instead of creating a second frame on first open', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    const frame = warmedEmbedFrame();

    expect(frame).not.toBeNull();

    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(document.querySelectorAll('dao-modal-frame')).toHaveLength(1);
    expect(document.querySelector('dao-modal-frame')).toBe(frame);
    expect(document.querySelector('dao-modal-frame')?.getAttribute('data-frame-warming')).toBeNull();
  });

  it('promotes the first warmed-frame without any extra activation state', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(warmedEmbedFrame()).not.toBeNull();

    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    const frame = document.querySelector<HTMLElement>('dao-modal-frame')!;
    expect(frame.getAttribute('data-frame-activating')).toBeNull();
  });

  it('clears a mismatched warmed frame when opening a different embed', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    const warmed = warmedEmbedFrame();
    expect(warmed).not.toBeNull();
    expect(warmed?.getAttribute('src')).toBe(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
    );

    // Force a src mismatch so consume fails; open must discard the orphan warm frame
    // instead of leaving an opacity-0 iframe in document.body.
    warmed!.setAttribute('src', 'https://daoyuan.mayuworld.com/embed/v52/characters/stale');
    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(document.querySelectorAll('dao-modal-frame[data-frame-warming="true"]')).toHaveLength(0);
    expect(document.querySelectorAll('dao-modal-frame')).toHaveLength(1);
    const openFrame = document.querySelector('dao-modal-frame');
    expect(openFrame?.getAttribute('data-frame-warming')).toBeNull();
    expect(openFrame?.getAttribute('src')).toBe(
      'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=dark',
    );
  });

  it('does not warm unsafe embed documents', async () => {
    const unsafeIndex = termIndexWithRecord({
      embedHref: 'data:text/html,<script>alert(2)</script>',
    });
    stubFetch(vi.fn(async () => new Response(JSON.stringify(unsafeIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]')).toBeNull();
    expect(warmedEmbedFrame()).toBeNull();
  });

  it('skips hidden embed warmup when Data Saver is enabled', async () => {
    const restoreConnection = overrideNavigatorConnection({ saveData: true });
    try {
      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        scanRules: messageBodyScanRules(),
        origin: 'https://daoyuan.mayuworld.com',
      });

      document.querySelector<HTMLElement>('dao-term')!.click();

      expect(warmedEmbedFrame()).toBeNull();
    } finally {
      restoreConnection();
    }
  });

  it('does not render thumbnails even when generated CDN thumbnails are available', async () => {
    const cdnThumbnailIndex = termIndexWithRecord({
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
    });
    stubFetch(vi.fn(async () => new Response(JSON.stringify(cdnThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    let popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector('[data-thumbnail]')).toBeNull();

    window.DaoYuanTermWidget.uninstall();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    const evilThumbnailIndex = termIndexWithRecord({
      imageThumb: 'https://evil.example/thumb.png',
    });
    stubFetch(vi.fn(async () => new Response(JSON.stringify(evilThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;

    expect(popoverRoot.querySelector('[data-thumbnail]')).toBeNull();
  });

  it('does not render unsafe hrefs, thumbnails, embeds, or iframe src values', async () => {
    const unsafeIndex = termIndexWithRecord({
      href: 'javascript:alert(1)',
      embedHref: 'data:text/html,<script>alert(2)</script>',
      imageThumb: 'data:image/svg+xml,<svg onload=alert(3)>',
    });
    stubFetch(vi.fn(async () => new Response(JSON.stringify(unsafeIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;

    expect(popoverRoot.querySelector('a[href]')).toBeNull();
    expect(popoverRoot.querySelector('[data-thumbnail]')).toBeNull();
    expect(popoverRoot.querySelector('[data-open-embed]')).toBeNull();
    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('does not render thumbnail URLs outside allowed origins', async () => {
    const alienThumbnailIndex = termIndexWithRecord({
      imageThumb: 'https://evil.example/thumb.png',
    });
    stubFetch(vi.fn(async () => new Response(JSON.stringify(alienThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-thumbnail]')).toBeNull();
  });

  it('repositions open popovers on viewport changes', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const term = document.querySelector<HTMLElement>('dao-term')!;
    let left = 32;
    term.getBoundingClientRect = vi.fn(() => rectAt(left));

    term.click();

    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    const initialPosition = popover.style.insetInlineStart;
    left = 96;

    window.dispatchEvent(new Event('resize'));

    expect(popover.style.insetInlineStart).not.toBe(initialPosition);
  });

  it('keeps a popover near a mid-viewport term when the rendered card fits below', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 720);

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.getBoundingClientRect = vi.fn(() => rectWithSize(160, 300, 40, 20));
    const popover = document.createElement('dao-term-popover') as HTMLElement & {
      configure(config: {
        anchor: Element;
        actionLabel: string;
        records: {
          primary: {
            id: string;
            kind: TermRecord['kind'];
            title: string;
            href: string;
            embedHref?: string;
            summary?: string;
            badgeLabel: string;
          };
          alternatives: [];
        };
      }): void;
    };
    popover.getBoundingClientRect = vi.fn(() => rectWithSize(0, 0, 280, 128));
    document.body.append(popover);
    popover.configure({
      anchor: term,
      actionLabel: '窥探天道',
      records: {
        primary: {
          id: termIndex.records[0].id,
          kind: termIndex.records[0].kind,
          title: termIndex.records[0].title,
          href: termIndex.records[0].href,
          embedHref: termIndex.records[0].embedHref,
          summary: termIndex.records[0].summary,
          badgeLabel: 'Character',
        },
        alternatives: [],
      },
    });

    expect(popover.getAttribute('data-placement')).toBe('bottom');
  });

  it('restores focus to the activating term when a popover closes with Escape', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      scanRules: messageBodyScanRules(),
      origin: 'https://daoyuan.mayuworld.com',
    });

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.click();

    const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
    popover.shadowRoot!.querySelector<HTMLButtonElement>('[data-open-embed]')!.focus();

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
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects install without mutating host DOM when custom elements are unavailable', async () => {
    vi.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    stubFetch(vi.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);
    vi.stubGlobal('customElements', undefined);

    try {
      await expect(import('./runtime')).resolves.toBeDefined();
      await expect(window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        scanRules: messageBodyScanRules(),
        origin: 'https://daoyuan.mayuworld.com',
      })).rejects.toThrow('DaoYuanTermWidget is not supported');

      expect(document.querySelector('dao-term')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
