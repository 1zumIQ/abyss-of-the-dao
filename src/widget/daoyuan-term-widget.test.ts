import { describe, expect, it, beforeEach, afterEach, jest } from '@jest/globals';
import type { TermIndex } from './term-index';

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
  });

  it('renders popover kind metadata and optional thumbnail', async () => {
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      messageSelector: '.mes_text',
      origin: 'https://daoyuan.mayuworld.com',
    });

    document.querySelector<HTMLElement>('dao-term')!.click();

    const popoverRoot = document.querySelector('dao-term-popover')!.shadowRoot!;
    const thumbnail = popoverRoot.querySelector<HTMLImageElement>('[data-thumbnail]');

    expect(popoverRoot.querySelector('[data-kind-badge]')?.textContent).toBe('Character');
    expect(thumbnail?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/characters/v52/images/%E6%9E%97%E9%9B%AA.thumb.webp?variant=small&v=1');
    expect(thumbnail?.getAttribute('alt')).toBe('林雪');
    expect(thumbnail?.getAttribute('width')).toBe('240');
    expect(thumbnail?.getAttribute('height')).toBe('320');
  });
});
