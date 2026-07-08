import { describe, expect, it, beforeEach, afterEach, jest } from '@jest/globals';
import type { TermIndex, TermRecord } from './term-index';

type TestWidgetApi = typeof window.DaoYuanTermWidget & {
  autoInstall(options?: Record<string, unknown>): Promise<{
    id: string;
    refresh(): void;
    uninstall(): void;
  } | undefined>;
};

const termIndex: TermIndex = {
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

function termIndexWithRecord(overrides: Partial<TermRecord>): TermIndex {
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

function termIndexWithRecords(records: TermRecord[]): TermIndex {
  return {
    ...termIndex,
    records,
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

function stubIframeWindow(iframe: HTMLIFrameElement): Window {
  const fakeWindow = { postMessage: jest.fn() } as unknown as Window;
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeWindow,
  });
  return fakeWindow;
}

function stubContentWindowForCreatedFrames(): { iframeWindow: Window; restore: () => void } {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  const fakeWindow = { postMessage: jest.fn() } as unknown as Window;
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

function embedDocumentPrefetchLinks(): HTMLLinkElement[] {
  return Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[data-dao-embed-prefetch]'));
}

function embedDocumentPrefetchScripts(): HTMLScriptElement[] {
  return Array.from(document.head.querySelectorAll<HTMLScriptElement>('script[type="speculationrules"][data-dao-embed-prefetch]'));
}

function embedDocumentPrefetchHints(): Element[] {
  return Array.from(document.head.querySelectorAll('[data-dao-embed-prefetch]'));
}

function appendHostNonceScript(nonce = 'host-csp-nonce'): HTMLScriptElement {
  const script = document.createElement('script');
  script.nonce = nonce;
  script.setAttribute('data-test-host-nonce', '');
  document.head.append(script);
  return script;
}

function overrideSpeculationRulesSupport(supported: boolean): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLScriptElement, 'supports');
  Object.defineProperty(window.HTMLScriptElement, 'supports', {
    configurable: true,
    value: jest.fn((type: string) => type === 'speculationrules' && supported),
  });

  return () => {
    if (descriptor) {
      Object.defineProperty(window.HTMLScriptElement, 'supports', descriptor);
      return;
    }

    delete (window.HTMLScriptElement as { supports?: unknown }).supports;
  };
}

async function runScheduledTimers(): Promise<void> {
  jest.runOnlyPendingTimers();
  await Promise.resolve();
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
    messageSelector: '.mes_text',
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
    jest.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    await import('./daoyuan-term-widget');
  });

  afterEach(() => {
    delete (global as { fetch?: typeof fetch }).fetch;
    window.DaoYuanTermWidget?.uninstall();
    document.head.querySelectorAll('[data-dao-embed-prefetch]').forEach((hint) => hint.remove());
    document.head.querySelectorAll('script[data-test-host-nonce]').forEach((script) => script.remove());
    jest.restoreAllMocks();
  });

  it('installs, loads the index, and highlights configured message nodes', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(instance.id).toMatch(/^dao-widget-/);
    expect(fetch).toHaveBeenCalledWith('https://daoyuan.mayuworld.com/scripts/prod/latest/term-index/v52.json');
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(mixedIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(mixedIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    const terms = Array.from(document.querySelectorAll<HTMLElement>('dao-term'));

    expect(new Set(terms.map((term) => term.getAttribute('data-term-kind')))).toEqual(new Set(['character', 'lore']));
    for (const term of terms) {
      const styleText = term.shadowRoot?.querySelector('style')?.textContent ?? '';
      expect(styleText).toContain('--dao-term-character-decoration: rgba(228, 200, 120, 0.56);');
      expect(styleText).toContain('--dao-term-character-decoration-hover: rgba(228, 200, 120, 0.9);');
      expect(styleText).toContain('--dao-term-lore-decoration: rgba(121, 205, 193, 0.64);');
      expect(styleText).toContain('--dao-term-lore-decoration-hover: rgba(158, 216, 207, 0.95);');
      expect(styleText).toContain('text-decoration-thickness: 0.09375rem;');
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
      messageSelector: '.mes_text',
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
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:3000/scripts/prod/latest/term-index/latest.json');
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
    const stop = jest.fn();
    const tavernBridge = {
      tavern_events: {
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_SWIPED: 'message_swiped',
        MORE_MESSAGES_LOADED: 'more_messages_loaded',
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
      },
      eventOn: jest.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
        return { stop };
      }),
      retrieveDisplayedMessage: jest.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
      getChatMessages: jest.fn((messageId: number, options: { role?: string; hide_state?: string }) => (
        options.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
      target: 'tavern-assistant-messages',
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
      getChatMessages: jest.fn((messageId: number, options?: { role?: string; hide_state?: string }) => {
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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
      target: 'tavern-assistant-messages',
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
      eventOn: jest.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener);
        return { stop: jest.fn() };
      }),
      retrieveDisplayedMessage: jest.fn((messageId: number) => ({
        length: 1,
        get: () => document.querySelector(`#message-${messageId} .mes_text`),
      })),
      getChatMessages: jest.fn((messageId: number, options: { role?: string; hide_state?: string }) => (
        options.role === 'assistant' && options.hide_state === 'unhidden' && messageId === 2
          ? [{ message_id: 2, role: 'assistant', is_hidden: false }]
          : []
      )),
    };

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
      target: 'tavern-assistant-messages',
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
      messageSelector: '.mes_text',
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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
      maxMatchesPerRoot: 1,
    });
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(1);

    document.querySelector('.mes_text')!.append(document.createTextNode('，林雪回头'));
    await flushObserverMicrotasks();

    expect(document.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('ignores widget-owned transient UI mutations for broad root installs', async () => {
    document.body.innerHTML = '<main><div class="mes_text">林雪出现，林雪又出现</div></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    const queryAllSpy = jest.spyOn(document.body, 'querySelectorAll');
    try {
      document.querySelector('#changed')!.append(document.createTextNode('，林雪出现'));
      await flushObserverMicrotasks();

      expect(queryAllSpy).not.toHaveBeenCalledWith('.mes_text');
      expect(document.querySelector('#changed dao-term')?.textContent).toBe('林雪');
      expect(document.querySelector('#unchanged dao-term')).toBeNull();
    } finally {
      queryAllSpy.mockRestore();
    }
  });

  it('highlights configured message roots inside appended wrapper subtrees', async () => {
    document.body.innerHTML = '<main id="messages"></main>';

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
      messageSelector: '.mes_text',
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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    expect(message.querySelectorAll('dao-term')).toHaveLength(2);
  });

  it('uninstall removes transient UI owned by that instance', async () => {
    const instance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    instance.uninstall();

    expect(document.querySelector('dao-term-popover')).toBeNull();

    const nextInstance = await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
      messageSelector: '[',
      origin: 'https://daoyuan.mayuworld.com',
    })).rejects.toThrow();

    expect(document.querySelector('dao-term')).toBeNull();
    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(document.querySelector('dao-modal-frame')).toBeNull();

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(indexes.shift()), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.querySelector('#first')!,
      version: 'v52',
      origin: 'https://daoyuan.mayuworld.com',
    });
    await window.DaoYuanTermWidget.install({
      root: document.querySelector('#second')!,
      version: 'v52',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('#first dao-term')!.click();
    document.querySelector<HTMLElement>('dao-term-popover')!
      .shadowRoot!
      .querySelector<HTMLButtonElement>('[data-open-embed]')!
      .click();

    expect(document.querySelector('dao-modal-frame')!.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/first-linxue');
  });

  it('opens a popover and then an iframe overlay from a term click', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    expect(frame.shadowRoot!.querySelector('.toolbar')).toBeNull();
    expect(frame.shadowRoot!.querySelector('.frame > iframe')).not.toBeNull();
    expect(frame.shadowRoot!.querySelector('[data-close]')).toBeNull();
  });

  it('switches duplicate term alternatives before opening the selected embed', async () => {
    document.body.innerHTML = '<main><div class="mes_text">东极青木域出现</div></main>';
    global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndexWithRecords([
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
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
      .toBe('https://daoyuan.mayuworld.com/embed/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83');
  });

  it('does not close the embed frame when the overlay receives a synthetic click', async () => {
    const { frame } = await installAndOpenModal();
    const overlay = frame.shadowRoot!.querySelector<HTMLElement>('.overlay')!;

    overlay.click();

    expect(document.querySelector('dao-modal-frame')).toBe(frame);
  });

  it('rebases canonical record links to the app origin from the term index', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({
      ...termIndex,
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.example.com',
    }), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://cdn.daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector('a[href]')).toBeNull();

    popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]')!.click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA');
  });

  it('does not focus the host iframe, posts parent requests, and restores focus on parent modal close', async () => {
    const iframeFocusSpy = jest.spyOn(HTMLIFrameElement.prototype, 'focus');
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
        { source: 'daoyuan-embed', version: 1, type: 'focus-request' },
        'https://daoyuan.mayuworld.com',
      );

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(iframeWindow.postMessage).toHaveBeenCalledWith(
        { source: 'daoyuan-embed', version: 1, type: 'close-request' },
        'https://daoyuan.mayuworld.com',
      );
      expect(document.querySelector('dao-modal-frame')).toBeNull();
      expectDaoTermControlFocused(term);
    } finally {
      restore();
    }
  });

  it('keeps host-side loading chrome visible until the iframe sends ready', async () => {
    const { frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);
    const dialog = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-dialog]');
    const loading = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-loading]');

    expect(frame.getAttribute('data-frame-ready')).toBeNull();
    expect(dialog?.getAttribute('aria-busy')).toBe('true');
    expect(loading).not.toBeNull();
    expect(loading?.getAttribute('aria-hidden')).toBeNull();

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
    expect(loading?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders a close button without full-page guidance when the iframe fails to load', async () => {
    const { frame, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));

    const fallback = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-fallback]');
    const link = fallback?.querySelector<HTMLAnchorElement>('a');
    const closeButton = fallback?.querySelector<HTMLButtonElement>('[data-frame-fallback-close]');
    const styles = Array.from(frame.shadowRoot!.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .join('\n');

    expect(fallback).not.toBeNull();
    expect(fallback?.textContent).not.toContain('Open the full page');
    expect(link).toBeNull();
    expect(closeButton).not.toBeNull();
    expect(closeButton?.textContent).toBe('Close');
    expect(styles).toMatch(/\.fallback__title\s*{[^}]*text-shadow:\s*0 0\.125rem 0\.375rem rgba\(0, 0, 0, 0\.92\),\s*0 0 1rem rgba\(0, 0, 0, 0\.72\),\s*0 0 2rem rgba\(0, 0, 0, 0\.48\);/s);
    expect(styles).toMatch(/\.fallback__text\s*{[^}]*text-shadow:\s*0 0\.125rem 0\.375rem rgba\(0, 0, 0, 0\.9\),\s*0 0 0\.875rem rgba\(0, 0, 0, 0\.72\),\s*0 0 1\.5rem rgba\(0, 0, 0, 0\.48\);/s);
    expect(styles).toMatch(/\.fallback__close\s*{[^}]*background:\s*#e4c878;[^}]*box-shadow:\s*0 0\.625rem 1\.5rem rgba\(0, 0, 0, 0\.58\),\s*0 0 2\.25rem rgba\(0, 0, 0, 0\.42\),\s*inset 0 0\.0625rem 0 rgba\(255, 255, 255, 0\.36\);/s);
  });

  it('closes embed error routes from a transparent host click surface', async () => {
    const { term, frame, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);

    window.dispatchEvent(new MessageEvent('message', {
      data: {
        source: 'daoyuan-embed',
        version: 1,
        type: 'route-change',
        payload: { path: '/embed/not-found' },
      },
      origin: 'https://daoyuan.mayuworld.com',
      source: iframeWindow,
    }));

    expect(frame.getAttribute('data-frame-close-surface')).toBe('true');

    frame.shadowRoot!
      .querySelector<HTMLButtonElement>('[data-frame-close-surface-button]')!
      .click();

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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;
    const styles = Array.from(popoverRoot.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .join('\n');
    const thumbnail = popoverRoot.querySelector<HTMLImageElement>('[data-thumbnail]');
    const fullPageLink = popoverRoot.querySelector<HTMLAnchorElement>('[data-open-page]');
    const embedButton = popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]');

    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('角色');
    expect(popoverRoot.querySelector('[data-term-popover-title]')?.textContent).toBe('林雪');
    expect(popoverRoot.querySelector('[data-term-popover-summary]')?.textContent).toBe('广寒宫圣女');
    expect(thumbnail).toBeNull();
    expect(fullPageLink).toBeNull();
    expect(popoverRoot.querySelector('a[href]')).toBeNull();
    expect(styles).toContain('.c-term-popover__shell::before');
    expect(styles).toContain(':host([data-placement="bottom"]) .c-term-popover__shell::before');
    expect(styles).toContain('0 0.875rem 2rem rgba(6, 7, 4, 0.36)');
    expect(styles).toContain('transform: translateY(0.0625rem) scale(0.98);');
    expect(styles).toContain('border: 0.0625rem solid rgba(228, 200, 120, 0.44);');
    expect(styles).toContain('border-radius: 0.3125rem;');
    expect(styles).toContain('font-size: 0.6875rem;');
    expect(styles).toContain('display: -webkit-box;');
    expect(styles).toContain('-webkit-line-clamp: 2;');
    expect(styles).toContain('-webkit-box-orient: vertical;');
    expect(styles).toContain('block-size: 1.375rem;');
    expect(styles).toContain('padding-inline: 0.375rem;');
    expect(styles).toContain('white-space: nowrap;');
    expect(styles).not.toContain('.c-term-popover__action-button-spinner');
    expect(styles).not.toContain('dao-popover-spin');
    expect(styles).not.toContain('linear-gradient');
    expect(styles).not.toContain('action-logo');
    expect(styles).not.toContain('0 0.125rem 0.375rem rgba(6, 7, 4, 0.25)');
    expect(embedButton?.getAttribute('aria-label')).toBe('窥探天道');
    expect(embedButton?.textContent?.trim()).toBe('窥探天道');
  });

  it('prefetches the safe embed document with speculation rules after opening a popover without opening the iframe modal', async () => {
    const restoreSpeculationRules = overrideSpeculationRulesSupport(true);
    try {
      appendHostNonceScript();
      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      });

      jest.useFakeTimers();
      document.querySelector<HTMLElement>('dao-term')!.click();

      expect(embedDocumentPrefetchHints()).toHaveLength(0);
      expect(document.querySelector('dao-modal-frame')).toBeNull();

      await runScheduledTimers();

      const scripts = embedDocumentPrefetchScripts();
      expect(scripts).toHaveLength(1);
      expect(JSON.parse(scripts[0].textContent ?? '{}')).toEqual({
        prefetch: [
          {
            source: 'list',
            urls: ['https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA'],
          },
        ],
      });
      expect(scripts[0].nonce).toBe('host-csp-nonce');
      expect(embedDocumentPrefetchLinks()).toHaveLength(0);
      expect(document.querySelector('dao-modal-frame')).toBeNull();

      document.querySelector<HTMLElement>('dao-term')!.click();
      await runScheduledTimers();

      expect(embedDocumentPrefetchScripts()).toHaveLength(1);
    } finally {
      restoreSpeculationRules();
      jest.useRealTimers();
    }
  });

  it('falls back to a legacy link prefetch when speculation rules support is present but no host nonce can be reused', async () => {
    const restoreSpeculationRules = overrideSpeculationRulesSupport(true);
    const fallbackEmbedHref = 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E6%9C%88';
    try {
      global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndexWithRecord({
        embedHref: fallbackEmbedHref,
      })), {
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      });

      jest.useFakeTimers();
      document.querySelector<HTMLElement>('dao-term')!.click();
      await runScheduledTimers();

      const links = embedDocumentPrefetchLinks();
      expect(links).toHaveLength(1);
      expect(links[0].rel).toBe('prefetch');
      expect(links[0].as).toBe('document');
      expect(links[0].href).toBe(fallbackEmbedHref);
      expect(embedDocumentPrefetchScripts()).toHaveLength(0);
    } finally {
      restoreSpeculationRules();
      jest.useRealTimers();
    }
  });

  it('falls back to a legacy link prefetch when speculation rules are unavailable', async () => {
    const restoreSpeculationRules = overrideSpeculationRulesSupport(false);
    const fallbackEmbedHref = 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9C%9C';
    try {
      global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndexWithRecord({
        embedHref: fallbackEmbedHref,
      })), {
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      });

      jest.useFakeTimers();
      document.querySelector<HTMLElement>('dao-term')!.click();
      await runScheduledTimers();

      const links = embedDocumentPrefetchLinks();
      expect(links).toHaveLength(1);
      expect(links[0].rel).toBe('prefetch');
      expect(links[0].as).toBe('document');
      expect(links[0].href).toBe(fallbackEmbedHref);
      expect(links[0].getAttribute('fetchpriority')).toBe('low');
      expect(embedDocumentPrefetchScripts()).toHaveLength(0);
    } finally {
      restoreSpeculationRules();
      jest.useRealTimers();
    }
  });

  it('does not prefetch unsafe embed documents', async () => {
    try {
      const unsafeIndex = termIndexWithRecord({
        embedHref: 'data:text/html,<script>alert(2)</script>',
      });
      global.fetch = jest.fn(async () => new Response(JSON.stringify(unsafeIndex), {
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      });

      jest.useFakeTimers();
      document.querySelector<HTMLElement>('dao-term')!.click();
      await runScheduledTimers();

      expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-open-embed]')).toBeNull();
      expect(embedDocumentPrefetchHints()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('skips embed document prefetch when Data Saver is enabled', async () => {
    const restoreConnection = overrideNavigatorConnection({ saveData: true });
    try {
      await window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      });

      jest.useFakeTimers();
      document.querySelector<HTMLElement>('dao-term')!.click();
      await runScheduledTimers();

      expect(embedDocumentPrefetchHints()).toHaveLength(0);
    } finally {
      restoreConnection();
      jest.useRealTimers();
    }
  });

  it('does not render thumbnails even when generated CDN thumbnails are available', async () => {
    const cdnThumbnailIndex = termIndexWithRecord({
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/images/thumbs/linxue.webp',
    });
    global.fetch = jest.fn(async () => new Response(JSON.stringify(cdnThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(evilThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(unsafeIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    global.fetch = jest.fn(async () => new Response(JSON.stringify(alienThumbnailIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    expect(document.querySelector('dao-term-popover')!.shadowRoot!.querySelector('[data-thumbnail]')).toBeNull();
  });

  it('repositions open popovers on viewport changes', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    const term = document.querySelector<HTMLElement>('dao-term')!;
    let left = 32;
    term.getBoundingClientRect = jest.fn(() => rectAt(left));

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
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1024,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 720,
    });

    const term = document.querySelector<HTMLElement>('dao-term')!;
    term.getBoundingClientRect = jest.fn(() => rectWithSize(160, 300, 40, 20));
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
    popover.getBoundingClientRect = jest.fn(() => rectWithSize(0, 0, 280, 128));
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

    expect(popover.style.insetBlockStart).toBe('328px');
    expect(popover.getAttribute('data-placement')).toBe('bottom');
    expect(popover.style.getPropertyValue('--dao-popover-arrow-inline')).toBe('20px');
  });

  it('restores focus to the activating term when a popover closes with Escape', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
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
    delete (global as { fetch?: typeof fetch }).fetch;
    window.DaoYuanTermWidget?.uninstall();
    jest.restoreAllMocks();
  });

  it('rejects install without mutating host DOM when custom elements are unavailable', async () => {
    const originalCustomElements = window.customElements;
    jest.resetModules();
    document.body.innerHTML = '<main><div class="mes_text">林雪出现</div></main>';
    global.fetch = jest.fn(async () => new Response(JSON.stringify(termIndex), {
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    Object.defineProperty(window, 'customElements', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(global, 'customElements', {
      configurable: true,
      value: undefined,
    });

    try {
      await expect(import('./daoyuan-term-widget')).resolves.toBeDefined();
      await expect(window.DaoYuanTermWidget.install({
        root: document.body,
        version: 'v52',
        messageSelector: '.mes_text',
        origin: 'https://daoyuan.mayuworld.com',
      })).rejects.toThrow('DaoYuanTermWidget is not supported');

      expect(document.querySelector('dao-term')).toBeNull();
    } finally {
      Object.defineProperty(window, 'customElements', {
        configurable: true,
        value: originalCustomElements,
      });
      Object.defineProperty(global, 'customElements', {
        configurable: true,
        value: originalCustomElements,
      });
    }
  });
});
