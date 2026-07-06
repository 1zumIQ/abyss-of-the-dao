import { describe, expect, it, beforeEach, afterEach, jest } from '@jest/globals';
import type { TermIndex, TermRecord } from './term-index';

const termIndex: TermIndex = {
  schemaVersion: 1,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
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

function stubIframeWindow(iframe: HTMLIFrameElement): Window {
  const fakeWindow = { postMessage: jest.fn() } as unknown as Window;
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeWindow,
  });
  return fakeWindow;
}

function expectDaoTermControlFocused(term: HTMLElement): void {
  const button = term.shadowRoot!.querySelector<HTMLButtonElement>('button')!;
  expect(term.shadowRoot!.activeElement).toBe(button);
  expect(document.activeElement).toBe(term);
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
    expect(fetch).toHaveBeenCalledWith('https://daoyuan.mayuworld.com/widgets/term-index/v52.json');
    expect(document.querySelector('dao-term')?.textContent).toBe('林雪');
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
    expect(frame.shadowRoot!.querySelector('.overlay[data-close]')).toBeNull();
    expect(frame.shadowRoot!.querySelector('.frame > .frame-close[data-close]')).toBeNull();
  });

  it('keeps modal close interactions inside the embed frame', async () => {
    const { frame } = await installAndOpenModal();
    const shadowRoot = frame.shadowRoot!;
    const overlay = shadowRoot.querySelector<HTMLElement>('.overlay')!;

    overlay.click();

    expect(document.querySelector('dao-modal-frame')).toBe(frame);
    expect(shadowRoot.querySelector('.frame > .frame-close[data-close]')).toBeNull();
  });

  it('closes the embed frame when its internal blank area is clicked', async () => {
    const { frame } = await installAndOpenModal();
    const frameSurface = frame.shadowRoot!.querySelector<HTMLElement>('.frame[data-close]')!;

    frameSurface.click();

    expect(document.querySelector('dao-modal-frame')).toBeNull();
  });

  it('rebases canonical record links to the configured local widget origin', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'http://127.0.0.1:3000',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector<HTMLElement>('dao-term-popover')!.shadowRoot!;
    expect(popoverRoot.querySelector<HTMLAnchorElement>('a[href]')?.getAttribute('href'))
      .toBe('http://127.0.0.1:3000/v52/characters/%E6%9E%97%E9%9B%AA');

    popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]')!.click();

    const frame = document.querySelector('dao-modal-frame')!;
    expect(frame.shadowRoot!.querySelector('iframe')?.getAttribute('src'))
      .toBe('http://127.0.0.1:3000/embed/v52/characters/%E6%9E%97%E9%9B%AA');
  });

  it('focuses the iframe, posts parent requests, and restores focus on parent modal close', async () => {
    const iframeFocusSpy = jest.spyOn(HTMLIFrameElement.prototype, 'focus');

    const { term, iframe } = await installAndOpenModal();
    const iframeWindow = stubIframeWindow(iframe);

    expect(iframeFocusSpy).toHaveBeenCalled();

    iframe.dispatchEvent(new Event('load'));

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
  });

  it('renders a canonical fallback link when the iframe fails to load', async () => {
    const { frame, iframe } = await installAndOpenModal();

    iframe.dispatchEvent(new Event('error'));

    const fallback = frame.shadowRoot!.querySelector<HTMLElement>('[data-frame-fallback]');
    const link = fallback?.querySelector<HTMLAnchorElement>('a');

    expect(fallback).not.toBeNull();
    expect(link?.getAttribute('href'))
      .toBe('https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA');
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
    const thumbnail = popoverRoot.querySelector<HTMLImageElement>('[data-thumbnail]');
    const fullPageLink = popoverRoot.querySelector<HTMLAnchorElement>('[data-open-page]');
    const embedButton = popoverRoot.querySelector<HTMLButtonElement>('[data-open-embed]');

    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('Character');
    expect(popoverRoot.querySelector('.title')?.textContent).toBe('林雪');
    expect(popoverRoot.querySelector('.summary')?.textContent).toBe('广寒宫圣女');
    expect(thumbnail).toBeNull();
    expect(fullPageLink?.getAttribute('aria-label')).toBe('Open full page');
    expect(fullPageLink?.textContent?.trim()).toBe('');
    expect(embedButton?.getAttribute('aria-label')).toBe('Open embed');
    expect(embedButton?.textContent?.trim()).toBe('');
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
