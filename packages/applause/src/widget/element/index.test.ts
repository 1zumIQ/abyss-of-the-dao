import { afterAll, afterEach, beforeAll, describe, expect, it, type Mock, vi } from 'vitest';
import {
  createApplauseEmbedReadyMessage,
  createApplauseEmbedMessage,
  decodeApplauseHostMessage,
  encodeApplauseEmbedMessage,
  type ApplauseEmbedMessage,
  type ApplauseHostMessage,
} from '@daoyuan/applause/protocol';
import {
  configureDaoyuanApplauseVersionPolicy,
  DAOYUAN_APPLAUSE_TAG,
  registerDaoyuanApplauseElement,
} from './';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@daoyuan/content/versioning';
import { decodeExternalAuthHostCapability } from '@daoyuan/auth/contracts';
import {
  DAOYUAN_APPLAUSE_READY_TIMEOUT_MS,
  getApplauseSurfaceRuntime,
  translateApplauseAnchor,
  translateApplauseGestureIntent,
  type DaoyuanApplauseElementPort,
} from '../runtime';

configureDaoyuanApplauseVersionPolicy({
  defaultVersion: DEFAULT_VERSION_KEY,
  normalizeVersion: normalizeVersionKey,
});
registerDaoyuanApplauseElement();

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

afterEach(() => {
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('daoyuan applause V2 web component', () => {
  it('renders a native shadow button while sharing one viewport iframe', () => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2" version="v52">甲</${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3" loading="eager" app-origin="https://ignored.example">乙</${DAOYUAN_APPLAUSE_TAG}>
    `;

    const elements = [...document.querySelectorAll<HTMLElement>(DAOYUAN_APPLAUSE_TAG)];
    const runtimeHost = getRuntimeHost();
    const iframe = getRuntimeFrame();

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

  it('announces external Auth after the applause frame is ready in TauriTavern', () => {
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
      const iframe = getRuntimeFrame();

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

  it('keeps the primary pointer as gesture owner when another touch starts', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
    const channelId = getChannelId(iframe);
    const postMessage = installFrameWindow(iframe).postMessage;
    const surface = element.shadowRoot?.querySelector<HTMLButtonElement>('button');
    if (!surface) throw new Error('Expected native applause surface.');
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));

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

  it('accepts touch pointerdown events that report button -1', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
    const channelId = getChannelId(iframe);
    const postMessage = installFrameWindow(iframe).postMessage;
    const surface = element.shadowRoot?.querySelector<HTMLButtonElement>('button');
    if (!surface) throw new Error('Expected native applause surface.');
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));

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

  it('validates the shared channel and mirrors state and surfaces to the active owner', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2" aria-label="为 林若悠 Applaud">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
    const frameWindow = installFrameWindow(iframe);
    const postMessage = frameWindow.postMessage;
    const channelId = getChannelId(iframe);
    const surfaceListener = vi.fn();
    element.addEventListener('daoyuan-applause-surface-change', surfaceListener);
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));

    element.shadowRoot?.querySelector('button')?.dispatchEvent(pointerEvent('pointerdown'));
    const gesture = lastPostedHostGesture(postMessage);
    expect(gesture.type).toBe('gesture');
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
  ])('relays the iframe action error $payload.code with its retryability', ({ payload, retryable }) => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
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

  it.each([false, true])('relays released action errors only while the owner remains registered (removed: %s)', (removed) => {
    document.body.innerHTML = `
      <${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>
      <${DAOYUAN_APPLAUSE_TAG} character-id="3">Other owner</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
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

  it('drops a late action error once its element applauds another character', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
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

  it('ignores messages for stale revisions after configuration changes', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
    const channelId = getChannelId(iframe);
    const postMessage = installFrameWindow(iframe).postMessage;
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));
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

  it('rejects a delayed auth close after a new applause interaction starts', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const element = getElement();
    const iframe = getRuntimeFrame();
    const channelId = getChannelId(iframe);
    const postMessage = installFrameWindow(iframe).postMessage;
    dispatchFrameMessage(iframe, createApplauseEmbedReadyMessage(channelId));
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

  it('reports a retryable shared ready timeout and rebuilds on retry', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
      const element = getElement();
      const firstFrame = getRuntimeFrame();

      element.shadowRoot?.querySelector<HTMLButtonElement>('button')
        ?.dispatchEvent(pointerEvent('pointerdown'));

      expect(HTMLElement.prototype.showPopover).not.toHaveBeenCalled();

      vi.advanceTimersByTime(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);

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
      const nextFrame = getRuntimeFrame();
      expect(nextFrame).not.toBe(firstFrame);
      dispatchFrameMessage(nextFrame, createApplauseEmbedReadyMessage(getChannelId(nextFrame)));
      expect(element.dataset.state).toBe('ready');
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps runtime failure evidence on the error event and in the local console', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
      const element = getElement();
      const errors: Array<Record<string, unknown>> = [];
      element.addEventListener('daoyuan-applause-error', (event) => {
        errors.push((event as CustomEvent<Record<string, unknown>>).detail);
      });

      getRuntimeFrame().dispatchEvent(new Event('load'));
      vi.advanceTimersByTime(DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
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
      const newerFrame = getRuntimeFrame();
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
      const nextFrame = getRuntimeFrame();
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

  it('releases the last owner and reconnects after a persisted page transition', () => {
    document.body.innerHTML = `<${DAOYUAN_APPLAUSE_TAG} character-id="2">Applaud</${DAOYUAN_APPLAUSE_TAG}>`;
    const firstFrame = getRuntimeFrame();
    window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
    expect(firstFrame.isConnected).toBe(false);
    window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
    const nextFrame = getRuntimeFrame();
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

  it('releases an active owner when its iframe window is destroyed', () => {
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
      ownerWindow = null;

      runtime.register(contender);

      expect(contender.hasAttribute('data-runtime-blocked')).toBe(false);
    } finally {
      ownerWindow = window;
      runtime.unregister(owner);
      runtime.unregister(contender);
    }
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

function getRuntimeFrame(): HTMLIFrameElement {
  const iframe = getRuntimeHost().shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
  if (!iframe) throw new Error('Expected shared applause iframe.');
  return iframe;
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
