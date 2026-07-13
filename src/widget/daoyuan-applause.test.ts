import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  createApplauseEmbedFeedbackMessage,
  createApplauseEmbedOverlayMessage,
  createApplauseEmbedStateMessage,
} from './applause-embed-messages';
import {
  DAOYUAN_APPLAUSE_COUNT_TAG,
  DAOYUAN_APPLAUSE_TAG,
} from './daoyuan-applause';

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
    expect(customElements.get(DAOYUAN_APPLAUSE_COUNT_TAG)).toBeDefined();
  });

  it('mirrors iframe state to attributes, declarative count content, and a composed event', () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG}
        character-id="2"
        app-origin="https://preview.daoyuan.example"
      >
        <span>Applaud <${DAOYUAN_APPLAUSE_COUNT_TAG}>…</${DAOYUAN_APPLAUSE_COUNT_TAG}></span>
      </${DAOYUAN_APPLAUSE_TAG}>
    `;
    const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG)!;
    const countElement = element.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_COUNT_TAG)!;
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
    expect(countElement.textContent).toBe('42');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('syncs unstyled count elements added after the iframe state arrives', async () => {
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

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedStateMessage(instanceId, {
        busy: false,
        count: 42,
        countText: '42',
        disabled: false,
        displayState: 'confirmed',
        holdState: 'idle',
      }),
      origin: 'https://preview.daoyuan.example',
      source: iframe.contentWindow,
    }));

    const wrapper = document.createElement('span');
    wrapper.innerHTML = `Current: <${DAOYUAN_APPLAUSE_COUNT_TAG}>loading</${DAOYUAN_APPLAUSE_COUNT_TAG}>`;
    element.append(wrapper);
    await Promise.resolve();

    const countElement = wrapper.querySelector(DAOYUAN_APPLAUSE_COUNT_TAG);
    expect(countElement?.textContent).toBe('42');
    expect(countElement?.shadowRoot).toBeNull();
  });

  it('uses one shared message listener for multiple applause instances', () => {
    const addEventListener = jest.spyOn(window, 'addEventListener');
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2"></${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3"></${DAOYUAN_APPLAUSE_TAG}>
    `;

    expect(addEventListener.mock.calls.filter(([type]) => type === 'message')).toHaveLength(1);
  });

  it('renders feedback in an isolated host popover while reserving iframe expansion for auth', () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG}
        character-id="2"
        app-origin="https://preview.daoyuan.example"
      >Applaud</${DAOYUAN_APPLAUSE_TAG}>
    `;
    const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG)!;
    const iframe = element.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe) throw new Error('Expected applause iframe');
    const frameWindow = { postMessage: jest.fn() } as unknown as Window;
    Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: frameWindow });
    const instanceId = new URL(iframe.src).searchParams.get('instanceId')!;
    const feedbackListener = jest.fn();
    const showPopover = jest.fn();
    const hidePopover = jest.fn();
    const feedback = element.shadowRoot?.querySelector<HTMLElement>('.c-daoyuan-applause__feedback');
    if (!feedback) throw new Error('Expected applause feedback');
    Object.assign(feedback, { showPopover, hidePopover });
    element.addEventListener('daoyuan-applause-feedback-change', feedbackListener);

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedFeedbackMessage(instanceId, {
        badge: { state: 'failed' },
        continuous: false,
        currentText: '+1',
        direction: 'up',
        open: true,
        quota: { limit: 200, remaining: 199, state: 'authoritative' },
        revision: 1,
      }),
      origin: 'https://preview.daoyuan.example',
      source: frameWindow,
    }));

    expect(element.hasAttribute('data-feedback-open')).toBe(true);
    expect(element.hasAttribute('data-overlay-open')).toBe(false);
    expect(feedback.hidden).toBe(false);
    expect(feedback.querySelector('.c-daoyuan-applause__number')?.textContent).toBe('+1');
    expect(feedback.querySelector('.c-daoyuan-applause__quota-number')?.textContent).toBe('199');
    expect(showPopover).toHaveBeenCalledTimes(1);
    expect(feedbackListener).toHaveBeenLastCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ feedbackOpen: true }),
    }));

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedOverlayMessage(instanceId, true),
      origin: 'https://preview.daoyuan.example',
      source: frameWindow,
    }));
    expect(element.hasAttribute('data-overlay-open')).toBe(true);
    expect(element.hasAttribute('data-feedback-open')).toBe(false);
    expect(feedback.hidden).toBe(true);
    expect(showPopover).toHaveBeenCalledTimes(1);
    expect(hidePopover).toHaveBeenCalledTimes(1);
    expect(feedbackListener).toHaveBeenLastCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ feedbackOpen: false }),
    }));

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedFeedbackMessage(instanceId, null),
      origin: 'https://preview.daoyuan.example',
      source: frameWindow,
    }));
    expect(element.hasAttribute('data-feedback-open')).toBe(false);
    expect(element.hasAttribute('data-overlay-open')).toBe(true);
    expect(feedback.hidden).toBe(true);
    expect(hidePopover).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new MessageEvent('message', {
      data: createApplauseEmbedOverlayMessage(instanceId, false),
      origin: 'https://preview.daoyuan.example',
      source: frameWindow,
    }));
    expect(element.hasAttribute('data-overlay-open')).toBe(false);
  });

  it('registers the message listener before attaching the iframe', () => {
    const addEventListener = jest.spyOn(window, 'addEventListener');
    const append = ShadowRoot.prototype.append;
    let listenerReadyAtFrameAttachment = false;
    jest.spyOn(ShadowRoot.prototype, 'append').mockImplementation(function (
      this: ShadowRoot,
      ...nodes: (Node | string)[]
    ) {
      if (nodes.some((node) => node instanceof HTMLIFrameElement)) {
        listenerReadyAtFrameAttachment = addEventListener.mock.calls
          .some(([type]) => type === 'message');
      }
      append.call(this, ...nodes);
    });

    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2"></${DAOYUAN_APPLAUSE_TAG}>
    `;

    expect(listenerReadyAtFrameAttachment).toBe(true);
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
