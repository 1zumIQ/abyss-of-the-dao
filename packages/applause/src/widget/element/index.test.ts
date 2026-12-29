import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { TimerHandle, TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createVirtualTimers, type VirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import {
  createApplauseEmbedReadyMessage,
  createApplauseEmbedMessage,
  decodeApplauseHostMessage,
  encodeApplauseEmbedMessage,
  type ApplauseEmbedMessage,
  type ApplauseHostMessage,
} from '@daoyuan/applause/protocol/embed-messages';
import {
  configureDaoyuanApplauseVersionPolicy,
  DAOYUAN_APPLAUSE_TAG,
  registerDaoyuanApplauseElement,
} from './';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@daoyuan/content/versioning';
import {
  DEFAULT_REGIONAL_PROBE_TIMEOUT_MS,
  invalidateRegionalAvailability,
  probeRegionalAvailability,
  readCachedRegionalAvailability,
  recordRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';
import { decodeExternalAuthHostCapability } from '@daoyuan/auth/contracts';
import {
  DAOYUAN_APPLAUSE_READY_TIMEOUT_MS,
  DEFAULT_APPLAUSE_APP_ORIGIN,
  getApplauseSurfaceRuntime,
  translateApplauseAnchor,
  translateApplauseGestureIntent,
  type DaoyuanApplauseElementPort,
} from '../runtime';

/**
 * The page window holds one surface runtime for the whole suite, so its timers
 * go through this port to a fresh virtual clock per test: a timer one test
 * leaves behind never fires in the next, and time still never runs backwards.
 */
let clock: VirtualTimers = createVirtualTimers();
type SuiteTimer = Readonly<{ clock: VirtualTimers; handle: TimerHandle }>;
const suiteTimers: TimerPort = {
  now: () => clock.port.now(),
  setTimeout: (callback, delayMs): SuiteTimer => ({ clock, handle: clock.port.setTimeout(callback, delayMs) }),
  clearTimeout: (timer) => {
    const { clock: owner, handle } = timer as SuiteTimer;
    owner.port.clearTimeout(handle);
  },
};

configureDaoyuanApplauseVersionPolicy({
  defaultVersion: DEFAULT_VERSION_KEY,
  normalizeVersion: normalizeVersionKey,
});
registerDaoyuanApplauseElement(window, suiteTimers);

/**
 * Joins the shared regional probe, or reads its cached result. The runtime
 * subscribed to the probe before the test did, so once this settles the
 * runtime has acted on the outcome.
 */
async function settleRegionalProbe(): Promise<void> {
  await probeRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN);
}

const originalShowPopover = HTMLElement.prototype.showPopover;
const originalHidePopover = HTMLElement.prototype.hidePopover;

beforeAll(() => {
  Object.defineProperties(HTMLElement.prototype, {
    showPopover: { configurable: true, value: vi.fn() },
    hidePopover: { configurable: true, value: vi.fn() },
  });
});

afterAll(() => {
  if (originalShowPopover) HTMLElement.prototype.showPopover = originalShowPopover;
  else delete (HTMLElement.prototype as { showPopover?: () => void }).showPopover;
  if (originalHidePopover) HTMLElement.prototype.hidePopover = originalHidePopover;
  else delete (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover;
});

function markerResponse(state: 'available' | 'restricted'): Response {
  return new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: state } });
}

beforeEach(() => {
  clock = createVirtualTimers(clock.port.now());
  recordRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN, 'available');
  vi.stubGlobal('fetch', vi.fn(async () => markerResponse('available')));
});

afterEach(() => {
  window.dispatchEvent(new Event('online'));
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('daoyuan applause V2 web component', () => {
  it('renders a native shadow button while sharing one viewport iframe', async () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2" version="v52">甲</${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3" loading="eager" app-origin="https://ignored.example">乙</${DAOYUAN_APPLAUSE_TAG}>
    `;

    const elements = [...document.querySelectorAll<HTMLElement>(DAOYUAN_APPLAUSE_TAG)];
    const iframe = await getRuntimeFrame();
    const runtimeHost = getRuntimeHost();

    expect(elements).toHaveLength(2);
    expect(elements[0]?.shadowRoot?.querySelector('button[part="surface"]')).not.toBeNull();
    expect(elements[0]?.shadowRoot?.querySelector('[part="visual"] slot')).not.toBeNull();
    expect(elements[0]?.shadowRoot?.querySelector('iframe')).toBeNull();
    expect(document.querySelectorAll('[data-daoyuan-applause-runtime]')).toHaveLength(1);
    expect(runtimeHost.parentElement).toBe(document.body);
    expect(new URL(iframe.src).pathname).toBe('/embed/applause');
    expect(new URL(iframe.src).hash).toMatch(/^#channel=[a-z0-9_-]{16,128}$/i);
    expect(iframe.getAttribute('sandbox')).toContain('allow-storage-access-by-user-activation');
    expect(iframe.getAttribute('allow')).toBe('storage-access');
  });

  it('announces external Auth after the applause frame is ready in TauriTavern', async () => {
    Object.defineProperty(window, '__TAURITAVERN__', {
      configurable: true,
      value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
    });
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentWindow',
    );
    const frameWindow = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => frameWindow,
    });
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2" loading="eager">赞</${DAOYUAN_APPLAUSE_TAG}>`;
      const iframe = await getRuntimeFrame();

      dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(getChannelId(iframe)));

      const capabilities = vi.mocked(frameWindow.postMessage).mock.calls.flatMap(
        ([value, targetOrigin]) => {
          const decoded = decodeExternalAuthHostCapability(value);
          return decoded ? [{ decoded, targetOrigin }] : [];
        },
      );
      expect(capabilities).toHaveLength(1);
      expect(capabilities[0]?.targetOrigin).toBe('https://daoyuan.mayuworld.com');
    } finally {
      if (descriptor) {
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', descriptor);
      }
    }
  });

  it('fails explicit invalid versions instead of falling back', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2" version="v999">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();

    expect(element.dataset.state).toBe('error');
    expect(element.dataset.errorScope).toBe('instance');
    expect(element.dataset.errorCode).toBe('invalid-version');
  });

  it('owns pointer gestures before an ancestor card can handle them', () => {
    document.body.innerHTML = `
      <button id="card"><${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}></button>
    `;
    const card = document.querySelector<HTMLButtonElement>('#card')!;
    const element = getElement();
    const surface = element.shadowRoot?.querySelector<HTMLButtonElement>('button');
    if (!surface) throw new Error('Expected native applause surface.');
    const cardPointerDown = vi.fn();
    card.addEventListener('pointerdown', cardPointerDown);

    surface.dispatchEvent(pointerEvent('pointerdown', { clientX: 12, clientY: 18 }));

    expect(cardPointerDown).not.toHaveBeenCalled();
    expect(element.hasAttribute('data-runtime-blocked')).toBe(false);
  });

  it('measures only the buttons under a hit card and gives the smallest hit the press', async () => {
    document.body.innerHTML = `
      <div id="card">
        <${DAOYUAN_APPLAUSE_TAG} character-id="2"></${DAOYUAN_APPLAUSE_TAG}>
        <${DAOYUAN_APPLAUSE_TAG} character-id="3"></${DAOYUAN_APPLAUSE_TAG}>
      </div>
      <${DAOYUAN_APPLAUSE_TAG} character-id="4"></${DAOYUAN_APPLAUSE_TAG}>
    `;
    const iframe = await getRuntimeFrame();
    const { postMessage } = installFrameWindow(iframe);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(getChannelId(iframe)));
    const card = document.getElementById('card')!;
    const [large, small, outside] = document.querySelectorAll(DAOYUAN_APPLAUSE_TAG);
    const measureLarge = vi.spyOn(large, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 80, 80));
    vi.spyOn(small, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 40));
    const measureOutside = vi.spyOn(outside, 'getBoundingClientRect');
    // jsdom has no hit testing.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => card });
    try {
      card.dispatchEvent(pointerEvent('pointerdown', { clientX: 12, clientY: 18 }));
      expect(lastPostedHostGesture(postMessage).payload.target?.characterId).toBe(3);
      expect(measureLarge).toHaveBeenCalledOnce();
      expect(measureOutside).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint');
    }
  });

  it('keeps the primary pointer as gesture owner when another touch starts', async () => {
    const { postMessage, surface } = await mountReadyApplause();

    surface.dispatchEvent(pointerEvent('pointerdown', {
      isPrimary: true,
      pointerId: 11,
      pointerType: 'touch',
    }));
    surface.dispatchEvent(pointerEvent('pointerdown', {
      isPrimary: false,
      pointerId: 12,
      pointerType: 'touch',
    }));
    surface.dispatchEvent(pointerEvent('pointerup', {
      isPrimary: true,
      pointerId: 11,
      pointerType: 'touch',
    }));

    const intents = postedHostMessages(postMessage)
      .filter((message) => message.type === 'gesture')
      .map((message) => message.payload.intent);
    expect(intents).toEqual([
      expect.objectContaining({ kind: 'pointer-start', pointerId: 11 }),
      { kind: 'pointer-end', pointerId: 11 },
    ]);
  });

  it('accepts touch pointerdown events that report button -1', async () => {
    const { postMessage, surface } = await mountReadyApplause();

    surface.dispatchEvent(pointerEvent('pointerdown', {
      button: -1,
      isPrimary: true,
      pointerId: 17,
      pointerType: 'touch',
    }));

    expect(postedHostMessages(postMessage)
      .some((message) => (
        message.type === 'gesture' && message.payload.intent.kind === 'pointer-start'
      ))).toBe(true);
  });

  it('sends only the final changed anchor in a frame and stops tracking a released owner', async () => {
    const { element, surface, postMessage } = await mountReadyApplause();
    let next = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callbacks.set(++next, callback);
      return next;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { callbacks.delete(id); });
    const paint = () => {
      for (const [id, callback] of callbacks) {
        callbacks.delete(id);
        callback(0);
      }
    };
    let left = 0;
    const rect = vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => new DOMRect(left, 2, 5, 8));
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    rect.mockClear();
    left = 10;
    window.dispatchEvent(new Event('scroll'));
    left = 20;
    window.dispatchEvent(new Event('resize'));
    paint();
    expect(rect).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('scroll'));
    paint();
    left = 30;
    window.dispatchEvent(new Event('scroll'));
    element.remove();
    paint();
    expect(postedHostMessages(postMessage).filter((message) => message.type === 'anchor'))
      .toMatchObject([{ payload: { left: 20 } }]);
  });

  it('translates a nested iframe anchor into the promoted surface viewport', () => {
    const surfaceWindow = { parent: undefined } as unknown as Window;
    const wrapperFrame = {
      clientLeft: 1,
      clientTop: 2,
      getBoundingClientRect: () => ({ left: 10, top: 20 }),
    } as unknown as HTMLIFrameElement;
    const childFrame = {
      clientLeft: 3,
      clientTop: 4,
      getBoundingClientRect: () => ({ left: 30, top: 40 }),
    } as unknown as HTMLIFrameElement;
    const wrapperWindow = {
      frameElement: wrapperFrame,
      parent: surfaceWindow,
    } as unknown as Window;
    const childWindow = {
      frameElement: childFrame,
      parent: wrapperWindow,
    } as unknown as Window;

    expect(translateApplauseAnchor(
      { height: 28, left: 5, top: 7, width: 40 },
      childWindow,
      surfaceWindow,
    )).toEqual({ height: 28, left: 49, top: 73, width: 40 });
  });

  it('uses the promoted surface coordinate space for pointer gestures', () => {
    const surfaceWindow = { parent: undefined } as unknown as Window;
    const frame = {
      clientLeft: 2,
      clientTop: 3,
      getBoundingClientRect: () => ({ left: 40, top: 60 }),
    } as unknown as HTMLIFrameElement;
    const sourceWindow = {
      frameElement: frame,
      parent: surfaceWindow,
    } as unknown as Window;

    expect(translateApplauseGestureIntent(
      {
        kind: 'pointer-start',
        clientX: 5,
        clientY: 7,
        elapsedMs: 0,
        pointerId: 1,
        pointerType: 'mouse',
      },
      sourceWindow,
      surfaceWindow,
    )).toEqual({
      kind: 'pointer-start',
      clientX: 47,
      clientY: 70,
      elapsedMs: 0,
      pointerId: 1,
      pointerType: 'mouse',
    });
  });

  it('validates the shared channel and mirrors state and surfaces to the active owner', async () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2" aria-label="为 林若悠 Applaud">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = await getRuntimeFrame();
    const frameWindow = installFrameWindow(iframe);
    const postMessage = frameWindow.postMessage;
    const channelId = getChannelId(iframe);
    const surfaceListener = vi.fn();
    element.addEventListener('daoyuan-applause-surface-change', surfaceListener);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));

    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);
    expect(gesture.payload.target).toEqual({
      characterId: 2,
      label: '为 林若悠 Applaud',
      version: DEFAULT_VERSION_KEY,
    });

    dispatchFrameMessage(iframe, createApplauseEmbedMessage({ ...gesture, channelId: `${channelId}-other` }, {
      type: 'state',
      payload: { busy: true, disabled: false, holdState: 'active' },
    }));
    expect(element.hasAttribute('data-busy')).toBe(false);

    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'state',
      payload: { busy: true, disabled: false, holdState: 'active' },
    }));
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'surface',
      payload: { surface: 'feedback' },
    }));

    expect(element.dataset.holdState).toBe('active');
    expect(element.hasAttribute('data-busy')).toBe(true);
    expect(element.dataset.surface).toBe('feedback');
    expect(HTMLElement.prototype.showPopover).toHaveBeenCalledTimes(1);
    expect(surfaceListener).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ surface: 'feedback' }),
    }));
  });

  it.each([
    { payload: { code: 'applause-unconfirmed', message: 'Applause could not be confirmed', retryable: false }, retryable: false },
    // Iframes released before the field keep the previous default.
    { payload: { code: 'action-error', message: 'Applause failed' }, retryable: true },
  ])('relays the iframe action error $payload.code with its retryability', async ({ payload, retryable }) => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = await getRuntimeFrame();
    const postMessage = installFrameWindow(iframe).postMessage;
    const errorListener = vi.fn();
    element.addEventListener('daoyuan-applause-error', errorListener);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(getChannelId(iframe)));
    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);

    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, { type: 'error', payload }));

    expect(errorListener).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ scope: 'action', code: payload.code, message: payload.message, retryable }),
    }));
  });

  it.each([false, true])('relays released action errors only while the owner remains registered (removed: %s)', async (removed) => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3">Other owner</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = await getRuntimeFrame();
    const postMessage = installFrameWindow(iframe).postMessage;
    const errorListener = vi.fn();
    const stateListener = vi.fn();
    element.addEventListener('daoyuan-applause-state-change', stateListener);
    element.addEventListener('daoyuan-applause-error', errorListener);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(getChannelId(iframe)));
    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, { type: 'surface', payload: { surface: 'feedback' } }));
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, { type: 'surface', payload: { surface: 'closed' } }));
    if (removed) element.remove();

    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'error',
      payload: { code: 'applause-unconfirmed', message: 'Applause could not be confirmed', retryable: false },
    }));
    // Other messages for a released interaction stay ignored.
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'state',
      payload: { busy: true, disabled: false, holdState: 'active' },
    }));

    expect(iframe.isConnected).toBe(true);
    expect(errorListener).toHaveBeenCalledTimes(removed ? 0 : 1);
    if (!removed) expect(errorListener).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.objectContaining({ scope: 'action', code: 'applause-unconfirmed', retryable: false }),
    }));
    expect(stateListener).not.toHaveBeenCalled();
  });

  it('drops a late action error once its element applauds another character', async () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = await getRuntimeFrame();
    const postMessage = installFrameWindow(iframe).postMessage;
    const errorListener = vi.fn();
    element.addEventListener('daoyuan-applause-error', errorListener);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(getChannelId(iframe)));
    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);

    element.setAttribute('character-id', '3');
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'error',
      payload: { code: 'applause-failed', message: 'Applause failed', retryable: true },
    }));

    expect(errorListener).not.toHaveBeenCalled();
    expect(element.hasAttribute('data-error-code')).toBe(false);
  });

  it('ignores messages for stale revisions after configuration changes', async () => {
    const { element, iframe, postMessage } = await mountReadyApplause();
    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);

    element.setAttribute('character-id', '3');
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(gesture, {
      type: 'state',
      payload: { busy: true, disabled: false, holdState: 'active' },
    }));

    expect(element.dataset.holdState).toBe('idle');
    expect(element.hasAttribute('data-busy')).toBe(false);
    expect(postedHostMessages(postMessage).some((message) => message.type === 'dismiss'))
      .toBe(true);
  });

  it('rejects a delayed auth close after a new applause interaction starts', async () => {
    const { element, iframe, postMessage } = await mountReadyApplause();
    const surface = element.shadowRoot?.querySelector<HTMLButtonElement>('button');
    if (!surface) throw new Error('Expected native applause surface.');

    surface.dispatchEvent(pointerEvent('pointerdown'));
    const authGesture = lastPostedHostGesture(postMessage);
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(authGesture, {
      type: 'surface',
      payload: { surface: 'auth' },
    }));
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(authGesture, {
      type: 'surface',
      payload: { surface: 'closed' },
    }));
    expect(postedHostMessages(postMessage).some((message) => (
      message.type === 'release' && message.revision === authGesture.revision
    ))).toBe(true);

    surface.dispatchEvent(pointerEvent('pointerdown'));
    const applauseGesture = lastPostedHostGesture(postMessage);
    expect(applauseGesture.revision).toBeGreaterThan(authGesture.revision);

    dispatchFrameMessage(iframe, createApplauseEmbedMessage(authGesture, {
      type: 'surface',
      payload: { surface: 'closed' },
    }));
    dispatchFrameMessage(iframe, createApplauseEmbedMessage(applauseGesture, {
      type: 'surface',
      payload: { surface: 'feedback' },
    }));

    expect(element.dataset.surface).toBe('feedback');
    expect(HTMLElement.prototype.showPopover).toHaveBeenCalledTimes(2);
  });

  it('reports a retryable shared ready timeout and rebuilds on retry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
      const element = getElement();
      const firstFrame = await getRuntimeFrame();

      element.shadowRoot?.querySelector<HTMLButtonElement>('button')
        ?.dispatchEvent(pointerEvent('pointerdown'));

      expect(HTMLElement.prototype.showPopover).not.toHaveBeenCalled();

      clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);

      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '[daoyuan-applause] The applause frame connection timed out.',
        expect.objectContaining({ code: 'ready-timeout', retryable: true, loadEventFired: false }),
      );
      expect(element.dataset.state).toBe('error');
      expect(element.dataset.errorScope).toBe('runtime');
      expect(element.dataset.errorCode).toBe('ready-timeout');
      expect(element.hasAttribute('data-retryable')).toBe(true);
      expect(document.querySelector('[data-daoyuan-applause-runtime]')).toBeNull();
      expect(firstFrame.isConnected).toBe(false);
      expect(HTMLElement.prototype.showPopover).not.toHaveBeenCalled();

      (element as HTMLElement & { retry(): void }).retry();
      const nextFrame = await getRuntimeFrame();
      expect(nextFrame).not.toBe(firstFrame);
      installFrameWindow(nextFrame);
      dispatchFrameMessage(nextFrame, createApplauseEmbedReadyMessage(getChannelId(nextFrame)));
      expect(element.dataset.state).toBe('ready');
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps runtime failure evidence on the error event and in the local console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
      const element = getElement();
      const errors: Array<Record<string, unknown>> = [];
      element.addEventListener('daoyuan-applause-error', (event) => {
        errors.push((event as CustomEvent<Record<string, unknown>>).detail);
      });

      element.dispatchEvent(pointerEvent('pointerdown'));
      (await getRuntimeFrame()).dispatchEvent(new Event('load'));
      clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
      expect(errors.at(-1)).toMatchObject({
        scope: 'runtime',
        code: 'ready-timeout',
        retryable: true,
        evidence: { loadEventFired: true, timeoutMs: DAOYUAN_APPLAUSE_READY_TIMEOUT_MS },
      });
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringContaining('connection timed out'),
        expect.objectContaining({ code: 'ready-timeout', loadEventFired: true }),
      );

      (element as HTMLElement & { retry(): void }).retry();
      const newerFrame = await getRuntimeFrame();
      installFrameWindow(newerFrame);
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          schemaVersion: 9,
          data: { source: 'daoyuan-applause-embed', type: 'ready', channelId: getChannelId(newerFrame) },
        },
        origin: new URL(newerFrame.src).origin,
        source: newerFrame.contentWindow,
      }));
      expect(errors.at(-1)).toMatchObject({
        code: 'protocol-error',
        evidence: { messageVersion: '9', messageType: 'ready', receivedBeforeReady: true },
      });

      (element as HTMLElement & { retry(): void }).retry();
      const nextFrame = await getRuntimeFrame();
      installFrameWindow(nextFrame);
      dispatchFrameMessage(nextFrame, createApplauseEmbedReadyMessage(getChannelId(nextFrame)));
      expect(element.dataset.state).toBe('ready');
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps instance configuration errors off the console', () => {
    const warn = vi.spyOn(console, 'warn');
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG}>Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
      expect(getElement().dataset.errorCode).toBe('missing-character-id');
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('releases the last owner and reconnects after a persisted page transition', async () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const firstFrame = await getRuntimeFrame();
    window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
    expect(firstFrame.isConnected).toBe(false);
    window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
    const nextFrame = await getRuntimeFrame();
    const postMessage = installFrameWindow(nextFrame).postMessage;
    dispatchFrameMessage(nextFrame, createApplauseEmbedReadyMessage(getChannelId(nextFrame)));
    const element = getElement();
    const button = element.shadowRoot!.querySelector('button')!;
    const action = vi.fn();
    element.addEventListener('daoyuan-applause-action', action);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const gesture = lastPostedHostGesture(postMessage);
    dispatchFrameMessage(nextFrame, createApplauseEmbedMessage(gesture, {
      type: 'action', payload: { continuous: false, count: 1 },
    }));
    expect(action).toHaveBeenCalledOnce();
    element.remove();
    expect(nextFrame.isConnected).toBe(false);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(document.querySelector('[aria-label="DaoYuan applause window"]')).toBeNull();
  });

  it('drops a pending press and its lock when the message iframe disappears before ready', async () => {
    const runtime = getApplauseSurfaceRuntime(window)?.runtime;
    if (!runtime) throw new Error('Expected shared applause runtime.');
    let ownerWindow: Window | null = window;
    const owner = fakeRuntimeElement('destroyed-owner', () => ownerWindow);
    const contender = fakeRuntimeElement('live-contender', () => window);

    try {
      runtime.register(owner);
      runtime.register(contender);
      runtime.beginGesture(owner, { kind: 'key-start', key: 'Enter', elapsedMs: 0 });
      expect(contender.hasAttribute('data-runtime-blocked')).toBe(true);
      const frame = await getRuntimeFrame();
      const { postMessage } = installFrameWindow(frame);
      ownerWindow = null;

      dispatchFrameMessage(frame, createApplauseEmbedReadyMessage(getChannelId(frame)));

      expect(postedHostMessages(postMessage).filter((message) => message.type === 'gesture')).toEqual([]);
      expect(contender.hasAttribute('data-runtime-blocked')).toBe(false);
    } finally {
      ownerWindow = window;
      runtime.unregister(owner);
      runtime.unregister(contender);
    }
  });

  it('accepts a press from a newly mounted button when the pending owner window disappeared', async () => {
    const runtime = getApplauseSurfaceRuntime(window)!.runtime;
    let ownerWindow: Window | null = window;
    const owner = fakeRuntimeElement('destroyed-owner', () => ownerWindow);
    runtime.register(owner);
    try {
      runtime.beginGesture(owner, { kind: 'key-start', key: 'Enter', elapsedMs: 0 });
      const frame = await getRuntimeFrame();
      const { postMessage } = installFrameWindow(frame);
      ownerWindow = null;
      mountButton({ 'character-id': '3' }).dispatchEvent(pointerEvent('pointerdown'));
      dispatchFrameMessage(frame, createApplauseEmbedReadyMessage(getChannelId(frame)));
      expect(lastPostedHostGesture(postMessage).payload.target?.characterId).toBe(3);
    } finally {
      runtime.unregister(owner);
    }
  });
});

function mountButton(attributes: Record<string, string> = {}): HTMLElement & { retry(): void } {
  const element = document.createElement(DAOYUAN_APPLAUSE_TAG) as HTMLElement & { retry(): void };
  element.setAttribute('character-id', '2');
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  document.body.append(element);
  return element;
}

function observeIntersections() {
  const observed = new Map<Element, () => void>();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe(target: Element) {
      observed.set(target, () => this.callback(
        [{ isIntersecting: true, target } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      ));
    }
    disconnect() { /* Queued callbacks can still arrive after disconnect. */ }
  });
  return observed;
}

const runtimeSelector = '[data-daoyuan-applause-runtime]';

describe('cold applause gestures', () => {
  it.each(['cancel', 'movement', 'revision', 'disconnect', 'frame removal', 'handshake failure'])(
    'discards an unsent gesture on %s, including when a late ready arrives',
    async (reason) => {
      const element = mountButton();
      const frame = await getRuntimeFrame();
      const { postMessage } = installFrameWindow(frame);
      const ready = createApplauseEmbedReadyMessage(getChannelId(frame));
      element.dispatchEvent(pointerEvent('pointerdown'));

      if (reason === 'cancel') {
        element.dispatchEvent(pointerEvent('pointercancel'));
        element.dispatchEvent(pointerEvent('pointerdown'));
      }
      if (reason === 'movement') {
        element.dispatchEvent(pointerEvent('pointermove', { clientX: 30 }));
        element.dispatchEvent(pointerEvent('pointermove'));
      }
      if (reason === 'revision') element.setAttribute('character-id', '3');
      if (reason === 'disconnect') element.remove();
      if (reason === 'frame removal') frame.remove();
      if (reason === 'handshake failure') {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        frame.dispatchEvent(new Event('error'));
      }

      element.dispatchEvent(pointerEvent('pointerup'));
      dispatchFrameMessage(frame, ready);
      expect(postedHostMessages(postMessage).filter((message) => message.type === 'gesture')).toEqual([]);
    },
  );
});

describe('regional applause prewarm', () => {
  const regionalError = expect.objectContaining({
    scope: 'runtime',
    code: 'iframe-load-failed',
    message: 'Applause is unavailable in this region.',
    retryable: true,
  });

  it.each([
    ['character-id', '0', '2'], ['version', 'unpublished', 'v52'], ['disabled', '', null],
  ] as const)('starts observing when a connected button gains a valid %s configuration', async (name, invalid, valid) => {
    const observations = observeIntersections();
    const element = mountButton({ [name]: invalid });
    expect(observations.has(element)).toBe(false);
    if (valid === null) element.removeAttribute(name);
    else element.setAttribute(name, valid);
    observations.get(element)!();
    expect((await getRuntimeFrame()).isConnected).toBe(true);
  });

  it.each([['disabled', ''], ['character-id', 'invalid']])(
    'ignores a queued intersection after the %s attribute makes the button ineligible',
    async (name, value) => {
      const observations = observeIntersections();
      const button = mountButton();
      const enterViewport = observations.get(button)!;
      button.setAttribute(name, value);
      enterViewport();
      await Promise.resolve();
      expect(document.querySelector(runtimeSelector)).toBeNull();
    },
  );

  // The CDN marker sees the CDN request's egress; the applause page may see another one.
  it('skips passive prewarm on one shared restricted marker but lets a press reach the applause frame', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    invalidateRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN);
    const fetch = vi.fn(async () => markerResponse('restricted'));
    vi.stubGlobal('fetch', fetch);
    const runtime = getApplauseSurfaceRuntime(window)!.runtime;
    const owners = Array.from({ length: 3 }, (_, index) => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const owner = fakeRuntimeElement('message-owner-' + index, () => frame.contentWindow);
      runtime.register(owner);
      runtime.prewarm();
      return owner;
    });
    try {
      await vi.waitFor(() => expect(readCachedRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN)?.state).toBe('restricted'));
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(document.querySelector(runtimeSelector)).toBeNull();
      expect(runtime.getState()).toBe('idle');
      const button = mountButton();
      button.dispatchEvent(pointerEvent('pointerdown'));
      const frame = await getRuntimeFrame();
      const { postMessage } = installFrameWindow(frame);
      dispatchFrameMessage(frame, createApplauseEmbedReadyMessage(getChannelId(frame)));
      expect(postedHostMessages(postMessage)).toContainEqual(expect.objectContaining({ type: 'gesture' }));
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      for (const owner of owners) runtime.unregister(owner);
    }
  });

  it('ends a later press on the applause page\'s own denial without a frame until retry', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const button = mountButton();
    const frame = await getRuntimeFrame();
    installFrameWindow(frame);
    window.dispatchEvent(new MessageEvent('message', {
      source: frame.contentWindow,
      origin: new URL(frame.src).origin,
      data: {
        schemaVersion: 1,
        data: { source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route: 'applause', channelId: getChannelId(frame) },
      },
    }));
    expect(frame.isConnected).toBe(false);
    const errors = vi.fn();
    button.addEventListener('daoyuan-applause-error', errors);
    button.dispatchEvent(pointerEvent('pointerdown'));
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ detail: regionalError }));
    expect(document.querySelector(runtimeSelector)).toBeNull();
    button.retry();
    expect((await getRuntimeFrame()).isConnected).toBe(true);
  });

  it.each(['disabled', 'removed'])('rechecks eligibility when the healthy probe outlives a %s button', async (reason) => {
    invalidateRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN);
    let finishMarker!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { finishMarker = resolve; }));
    const button = mountButton();
    if (reason === 'removed') button.remove();
    else button.setAttribute('disabled', '');
    finishMarker(markerResponse('available'));
    await settleRegionalProbe();
    expect(document.querySelector(runtimeSelector)).toBeNull();
  });

  it.each(['pending', 'unknown'])('bounds a deliberate press with a %s marker and a blackholed frame', async (marker) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    invalidateRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN);
    const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetch);
    const button = mountButton();
    const errors = vi.fn();
    button.addEventListener('daoyuan-applause-error', errors);
    const markerRequestAborted = () => fetch.mock.calls[0]?.[1].signal?.aborted;
    if (marker === 'unknown') {
      clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
      expect(markerRequestAborted()).toBe(true);
      await settleRegionalProbe();
    }
    expect(document.querySelector(runtimeSelector)).toBeNull();
    expect(errors).not.toHaveBeenCalled();

    button.dispatchEvent(pointerEvent('pointerdown'));
    expect(button.dataset.holdState).toBe('arming');
    expect(button.dataset.state).toBe('loading');
    const pressTime = clock.port.now();
    if (marker === 'pending') {
      expect(document.querySelector(runtimeSelector)).toBeNull();
      expect(markerRequestAborted()).toBe(false);
      clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
      expect(markerRequestAborted()).toBe(true);
    }
    const frame = await getRuntimeFrame();
    const { postMessage } = installFrameWindow(frame);
    clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS - (clock.port.now() - pressTime));
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.objectContaining({ code: 'ready-timeout' }) }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(postedHostMessages(postMessage)).toEqual([]);
  });

  it('retains a passive failure that raised no event across replacement of the last button until cooldown expires', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const button = mountButton();
    const frame = await getRuntimeFrame();
    const errors = vi.fn();
    button.addEventListener('daoyuan-applause-error', errors);
    clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
    button.remove();
    const replacement = mountButton();
    await settleRegionalProbe();
    expect(frame.isConnected).toBe(false);
    expect(document.querySelector(runtimeSelector)).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({ code: 'ready-timeout', prewarm: true }));
    replacement.remove();
    clock.advance(15_001);
    mountButton();
    expect((await getRuntimeFrame()).isConnected).toBe(true);
  });

  it('delivers a press to the ready iframe after a restricted marker result', async () => {
    const button = mountButton();
    const frame = await getRuntimeFrame();
    const { postMessage } = installFrameWindow(frame);
    dispatchFrameMessage(frame, createApplauseEmbedReadyMessage(getChannelId(frame)));
    vi.stubGlobal('fetch', async () => markerResponse('restricted'));
    await probeRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN, { forceRefresh: true });

    button.dispatchEvent(pointerEvent('pointerdown'));
    expect(postedHostMessages(postMessage)).toContainEqual(expect.objectContaining({ type: 'gesture' }));
    expect(frame.isConnected).toBe(true);
  });

  it('gives a late press the entire ready budget on the original passive frame', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const button = mountButton();
    const frame = await getRuntimeFrame();
    clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS - 240);
    button.dispatchEvent(pointerEvent('pointerdown'));
    clock.advance(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS - 1);
    expect(frame.isConnected).toBe(true);
    expect(document.querySelectorAll(runtimeSelector)).toHaveLength(1);
    expect(button.dataset.state).toBe('loading');
    clock.advance(1);
    expect(frame.isConnected).toBe(false);
    expect(button.dataset.errorCode).toBe('ready-timeout');
  });

  it.each(['passive', 'active'])('honors only a matching pre-ready denial during %s loading and retries cleanly', async (mode) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const button = mountButton();
    const otherButton = mountButton();
    const frame = await getRuntimeFrame();
    const { postMessage } = installFrameWindow(frame);
    const channelId = getChannelId(frame);
    if (mode === 'active') button.dispatchEvent(pointerEvent('pointerdown'));
    const errors = vi.fn();
    button.addEventListener('daoyuan-applause-error', errors);
    const denial = {
      schemaVersion: 1,
      data: { source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route: 'applause', channelId },
    };
    const event = { source: frame.contentWindow, origin: new URL(frame.src).origin, data: denial };
    for (const mismatch of [
      { origin: 'https://wrong.example' }, { source: window },
      { data: { ...denial, data: { ...denial.data, channelId: channelId + '-other' } } },
      { data: { ...denial, data: { ...denial.data, route: 'opening-presets' } } },
    ]) window.dispatchEvent(new MessageEvent('message', { ...event, ...mismatch }));
    expect(await getRuntimeFrame()).toBe(frame);
    window.dispatchEvent(new MessageEvent('message', event));
    dispatchFrameMessage(frame, createApplauseEmbedReadyMessage(channelId));
    expect(frame.isConnected).toBe(false);
    expect(otherButton.hasAttribute('data-runtime-blocked')).toBe(false);
    expect(postedHostMessages(postMessage)).toEqual([]);
    expect(readCachedRegionalAvailability(window, DEFAULT_APPLAUSE_APP_ORIGIN)?.state).toBe('restricted');
    if (mode === 'active') {
      expect(errors).toHaveBeenCalledWith(expect.objectContaining({ detail: regionalError }));
    } else {
      expect(errors).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    }
    if (mode === 'active') window.dispatchEvent(new Event('online'));
    button.retry();
    const fresh = await getRuntimeFrame();
    const freshWindow = installFrameWindow(fresh);
    dispatchFrameMessage(fresh, createApplauseEmbedReadyMessage(getChannelId(fresh)));
    expect(button.dataset.state).toBe('ready');
    expect(postedHostMessages(freshWindow.postMessage)).toEqual([]);
  });
});

function fakeRuntimeElement(
  ownerId: string,
  defaultView: () => Window | null,
): DaoyuanApplauseElementPort {
  const attributes = new Set<string>();
  let revision = 0;
  return {
    ownerId,
    isConnected: true,
    dataset: {},
    get revision() {
      return revision;
    },
    ownerDocument: {
      get defaultView() {
        return defaultView();
      },
    },
    beginInteractionRevision: () => {
      revision += 1;
      return revision;
    },
    getAnchor: () => ({ height: 1, left: 0, top: 0, width: 1 }),
    getConfig: () => ({ characterId: 2, label: 'Applaud', version: DEFAULT_VERSION_KEY }),
    hasAttribute: (name: string) => attributes.has(name),
    isInteractionDisabled: () => false,
    receiveRuntimeMessage: () => undefined,
    receiveRuntimeState: () => undefined,
    removeAttribute: (name: string) => {
      attributes.delete(name);
    },
    reportError: () => undefined,
    restoreFocus: () => undefined,
    toggleAttribute: (name: string, force?: boolean) => {
      const enabled = force ?? !attributes.has(name);
      if (enabled) attributes.add(name);
      else attributes.delete(name);
      return enabled;
    },
  } as unknown as DaoyuanApplauseElementPort;
}

/** Mounts one applause button whose shared runtime frame has reported ready. */
async function mountReadyApplause() {
  document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
  const element = getElement();
  const iframe = await getRuntimeFrame();
  const channelId = getChannelId(iframe);
  const { postMessage } = installFrameWindow(iframe);
  const surface = element.shadowRoot?.querySelector<HTMLButtonElement>('button');
  if (!surface) throw new Error('Expected native applause surface.');
  dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));
  return { element, iframe, channelId, postMessage, surface };
}

function getElement(): HTMLElement {
  const element = document.querySelector<HTMLElement>(DAOYUAN_APPLAUSE_TAG);
  if (!element) throw new Error('Expected applause element.');
  return element;
}

function getRuntimeHost(): HTMLElement {
  const host = document.querySelector<HTMLElement>('[data-daoyuan-applause-runtime]');
  if (!host) throw new Error('Expected shared applause runtime.');
  return host;
}

async function getRuntimeFrame(): Promise<HTMLIFrameElement> {
  return vi.waitFor(() => {
    const iframe = getRuntimeHost().shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe) throw new Error('Expected shared applause iframe.');
    return iframe;
  }, { interval: 1 });
}

function getChannelId(iframe: HTMLIFrameElement): string {
  const channelId = new URLSearchParams(new URL(iframe.src).hash.slice(1)).get('channel');
  if (!channelId) throw new Error('Expected runtime channel.');
  return channelId;
}

function dispatchFrameMessage(iframe: HTMLIFrameElement, data: ApplauseEmbedMessage): void {
  window.dispatchEvent(new MessageEvent('message', {
    data: encodeApplauseEmbedMessage(data),
    origin: new URL(iframe.src).origin,
    source: iframe.contentWindow,
  }));
}

function postedHostMessages(postMessage: Mock): ApplauseHostMessage[] {
  return postMessage.mock.calls.flatMap(([value]) => {
    const decoded = decodeApplauseHostMessage(value, () => true);
    return decoded ? [decoded] : [];
  });
}

function lastPostedHostGesture(
  postMessage: Mock,
): Extract<ApplauseHostMessage, { type: 'gesture' }> {
  const message = decodeApplauseHostMessage(postMessage.mock.calls.at(-1)?.[0], () => true);
  if (!message || message.type !== 'gesture') {
    throw new Error('Expected a posted applause host gesture.');
  }
  return message;
}

function installFrameWindow(iframe: HTMLIFrameElement): { postMessage: Mock } {
  const frameWindow = { postMessage: vi.fn() };
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: frameWindow,
  });
  return frameWindow;
}

function pointerEvent(
  type: string,
  init: {
    button?: number;
    clientX?: number;
    clientY?: number;
    isPrimary?: boolean;
    pointerId?: number;
    pointerType?: string;
  } = {},
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    button: init.button ?? 0,
    cancelable: true,
    composed: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  }) as PointerEvent;
  Object.defineProperties(event, {
    isPrimary: { value: init.isPrimary ?? true },
    pointerId: { value: init.pointerId ?? 1 },
    pointerType: { value: init.pointerType ?? 'mouse' },
  });
  return event;
}
