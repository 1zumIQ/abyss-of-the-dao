import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createApplauseEmbedStateMessage } from './applause-embed-messages';
import { DAOYUAN_APPLAUSE_TAG } from './daoyuan-applause';

afterEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('daoyuan applause web component', () => {
  it('creates a sandboxed, headless iframe over host-controlled content', () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG}
        character-id="2"
        version="v52"
        app-origin="https://preview.daoyuan.example"
      ><span class="host-visual">👏</span></${DAOYUAN_APPLAUSE_TAG}>
    `;

    const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG);
    const iframe = element?.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');

    expect(iframe).not.toBeNull();
    expect(iframe?.src).toContain('https://preview.daoyuan.example/embed/applause/v52');
    expect(iframe?.src).toContain('characterId=2');
    expect(iframe?.src).not.toContain('size=');
    expect(iframe?.getAttribute('sandbox')).toContain('allow-storage-access-by-user-activation');
    expect(iframe?.getAttribute('sandbox')).toContain('allow-same-origin');
    expect(iframe?.allow).toBe('storage-access');
    expect(element?.shadowRoot?.querySelector('button')).toBeNull();
    expect(element?.shadowRoot?.querySelector('slot')).not.toBeNull();
    expect(element?.querySelector('.host-visual')?.textContent).toBe('👏');
    expect(element?.hasAttribute('data-daoyuan-term-ignore')).toBe(true);
  });

  it('mirrors iframe state as host attributes and a composed event', () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG}
        character-id="2"
        app-origin="https://preview.daoyuan.example"
      >Applaud</${DAOYUAN_APPLAUSE_TAG}>
    `;
    const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG)!;
    const iframe = element.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe) throw new Error('Expected applause iframe');
    const instanceId = new URL(iframe.src).searchParams.get('instanceId')!;
    const listener = jest.fn();
    element.addEventListener('daoyuan-applause-state-change', listener);

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedStateMessage(instanceId, {
        busy: true,
        count: 42,
        countText: '42',
        disabled: false,
        displayState: 'confirmed',
        holdState: 'active',
      }),
      origin: 'https://preview.daoyuan.example',
      source: iframe.contentWindow,
    }));

    expect(element.dataset.count).toBe('42');
    expect(element.dataset.countText).toBe('42');
    expect(element.dataset.displayState).toBe('confirmed');
    expect(element.dataset.holdState).toBe('active');
    expect(element.hasAttribute('data-busy')).toBe(true);
    expect(element.hasAttribute('data-disabled')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('uses one shared message listener for multiple applause instances', () => {
    const addEventListener = jest.spyOn(window, 'addEventListener');
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2"></${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3"></${DAOYUAN_APPLAUSE_TAG}>
    `;

    expect(addEventListener.mock.calls.filter(([type]) => type === 'message')).toHaveLength(1);
  });

  it('fails closed without injecting an opinionated error presentation', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG}>Custom visual</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG)!;

    expect(element.getAttribute('data-state')).toBe('error');
    expect(element.dataset.error).toBe('缺少 character-id');
    expect(element.shadowRoot?.querySelector('iframe')).toBeNull();
    expect(element.textContent).toContain('Custom visual');
  });
});
