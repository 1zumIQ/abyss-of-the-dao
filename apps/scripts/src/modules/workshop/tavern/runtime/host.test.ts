import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_HOST_API_KEY,
} from './contracts';
import { installWorkshopTavernHost } from './host';

const buttonId = 'daoyuan-workshop-open-button';
const modalId = 'daoyuan-workshop-modal';

class FakeMessagePort extends EventTarget {
  peer: FakeMessagePort | null = null;
  closed = false;

  postMessage(data: unknown): void {
    if (this.closed) return;
    queueMicrotask(() => {
      if (this.peer?.closed === false) {
        this.peer.dispatchEvent(new MessageEvent('message', { data }));
      }
    });
  }

  start(): void {}

  close(): void {
    this.closed = true;
  }
}

class FakeMessageChannel {
  static readonly instances: FakeMessageChannel[] = [];

  readonly port1 = new FakeMessagePort();
  readonly port2 = new FakeMessagePort();

  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
    FakeMessageChannel.instances.push(this);
  }
}

function resetMessageChannels(): void {
  FakeMessageChannel.instances.splice(0);
}

function stubIframeWindow(iframe: HTMLIFrameElement): Window {
  const frameWindow = { postMessage: vi.fn() } as unknown as Window;
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: frameWindow,
  });
  return frameWindow;
}

function installBridge(
  onStop: () => void = () => undefined,
  getCurrentCharacterId: () => unknown = () => 'character.png',
): void {
  const noArgs = () => undefined;
  Object.assign(window as unknown as Record<string, unknown>, {
    [WORKSHOP_TAVERN_BRIDGE_KEY]: {
      getCurrentCharacterId,
      getCurrentCharacterName: noArgs,
      getWorldbookNames: noArgs,
      getCharWorldbookNames: noArgs,
      getWorldbook: noArgs,
      getTavernRegexes: noArgs,
      replaceTavernRegexes: noArgs,
      createOrReplaceWorldbook: noArgs,
      rebindCharWorldbooks: noArgs,
      onChatChanged: () => ({ stop: onStop }),
    },
  });
}

function registration(releaseId: string) {
  return {
    releaseId,
    channel: 'preview' as const,
    workshopOrigin: window.location.origin,
  };
}

afterEach(() => {
  vi.useRealTimers();
  resetMessageChannels();
  document.getElementById(buttonId)?.remove();
  document.getElementById(modalId)?.remove();
  document.getElementById('daoyuan-workshop-host-styles')?.remove();
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_HOST_API_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_BRIDGE_KEY
  ];
});

describe('Workshop Tavern parent host', () => {
  it('retries a lost offer with a fresh attempt before declaring ready', async () => {
    vi.useFakeTimers();
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    try {
      installBridge();
      installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const modal = document.getElementById(modalId)!;
      const iframe = modal.querySelector('iframe')!;
      const frameWindow = stubIframeWindow(iframe);
      iframe.dispatchEvent(new Event('load'));

      expect(modal.textContent).toContain('正在连接本地控制器');
      expect(FakeMessageChannel.instances).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(1_000);

      expect(FakeMessageChannel.instances.length).toBeGreaterThan(1);
      const calls = vi.mocked(frameWindow.postMessage).mock.calls as never as unknown[][];
      const firstOffer = workshopTavernHostMessageCodec.decode(
        calls[0][0],
      ).data;
      const [offer, , transferred] = calls.at(-1)!;
      const decodedOffer = workshopTavernHostMessageCodec.decode(offer).data;
      expect(decodedOffer.type).toBe('ready');
      if (decodedOffer.type !== 'ready') throw new TypeError('Expected offer');
      if (firstOffer.type !== 'ready') throw new TypeError('Expected offer');
      expect(decodedOffer.actionId).not.toBe(firstOffer.actionId);
      expect(decodedOffer.channelId).not.toBe(firstOffer.channelId);
      expect(decodedOffer.sessionNonce).not.toBe(firstOffer.sessionNonce);
      expect(FakeMessageChannel.instances[0].port1.closed).toBe(true);
      expect(modal.textContent).toContain('正在连接本地控制器');

      const childPort = (transferred as unknown as FakeMessagePort[])[0]!;
      const ready = new Promise<void>((resolve) => {
        childPort.addEventListener('message', (event) => {
          const decoded = workshopTavernHostMessageCodec.decode(
            (event as MessageEvent<unknown>).data,
          ).data;
          if (decoded.type === 'ready') resolve();
        });
      });
      childPort.start();
      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: decodedOffer.channelId,
        sessionNonce: decodedOffer.sessionNonce,
        type: 'handshake',
        actionId: decodedOffer.actionId,
      }));

      await ready;
      expect(modal.textContent).toContain('本地控制器已连接');
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });

  it('fails at the connection deadline and releases the unconfirmed frame', async () => {
    vi.useFakeTimers();
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    try {
      installBridge();
      installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const modal = document.getElementById(modalId)!;
      const iframe = modal.querySelector('iframe')!;
      stubIframeWindow(iframe);
      iframe.dispatchEvent(new Event('load'));

      await vi.advanceTimersByTimeAsync(5_000);

      expect(modal.querySelector('iframe')).toBeNull();
      expect(modal.textContent).toContain('本地控制器连接失败');
      const reload = [...modal.querySelectorAll('button')]
        .find((button) => button.textContent === '重新加载');
      expect(reload?.hidden).toBe(false);
      expect(FakeMessageChannel.instances.every(
        (channel) => channel.port1.closed,
      )).toBe(true);
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });

  it('keeps a confirmed attempt while the controller acknowledgement is pending', async () => {
    vi.useFakeTimers();
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    let resolveCharacter!: (value: string) => void;
    const character = new Promise<string>((resolve) => {
      resolveCharacter = resolve;
    });
    try {
      installBridge(undefined, () => character);
      installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const modal = document.getElementById(modalId)!;
      const iframe = modal.querySelector('iframe')!;
      const frameWindow = stubIframeWindow(iframe);
      iframe.dispatchEvent(new Event('load'));
      const calls = vi.mocked(frameWindow.postMessage).mock.calls as never as unknown[][];
      const [offer, , transferred] = calls.at(-1)!;
      const decodedOffer = workshopTavernHostMessageCodec.decode(offer).data;
      if (decodedOffer.type !== 'ready') throw new TypeError('Expected offer');
      const childPort = (transferred as unknown as FakeMessagePort[])[0]!;
      childPort.start();
      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: decodedOffer.channelId,
        sessionNonce: decodedOffer.sessionNonce,
        type: 'handshake',
        actionId: decodedOffer.actionId,
      }));

      await vi.advanceTimersByTimeAsync(1_000);

      expect(FakeMessageChannel.instances).toHaveLength(1);
      expect(modal.textContent).toContain('正在连接本地控制器');

      resolveCharacter('character.png');
      await vi.runAllTimersAsync();

      expect(modal.textContent).toContain('本地控制器已连接');
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });

  it('keeps one button across repeated bootstrap registration', () => {
    installBridge();
    const first = installWorkshopTavernHost(registration('release-1'));
    const second = installWorkshopTavernHost(registration('release-2'));

    expect(second).toBe(first);
    expect(document.querySelectorAll(`#${buttonId}`)).toHaveLength(1);

    first.uninstall();
    expect(document.getElementById(buttonId)).toBeNull();
    first.registerBridge(registration('release-3'));
    expect(document.querySelectorAll(`#${buttonId}`)).toHaveLength(1);
  });

  it('keeps the loaded controller identity across bootstrap hot reload', () => {
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    try {
      installBridge();
      const api = installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const modal = document.getElementById(modalId);
      expect(modal?.hidden).toBe(false);
      expect(modal?.querySelector('iframe')).not.toBeNull();

      api.registerBridge(registration('release-2'));
      expect(modal?.hidden).toBe(false);
      expect(modal?.querySelector('iframe')).toBeNull();
      expect(modal?.textContent).toContain('控制器已重新加载');
      const reload = [...(modal?.querySelectorAll('button') ?? [])]
        .find((button) => button.textContent === '重新加载');
      expect(reload?.hidden).toBe(false);

      reload?.click();
      const reloadedFrame = modal?.querySelector('iframe');
      expect(reloadedFrame).not.toBeNull();
      const frameWindow = stubIframeWindow(reloadedFrame!);
      reloadedFrame?.dispatchEvent(new Event('load'));
      const offer = workshopTavernHostMessageCodec.decode(
        vi.mocked(frameWindow.postMessage).mock.calls[0]![0],
      ).data;
      expect(offer).toMatchObject({
        type: 'ready',
        releaseId: 'release-1',
      });
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });

  it('cleans the connected character-change listener on hot reload', async () => {
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    const stopped: string[] = [];
    try {
      installBridge(() => stopped.push('stopped'));
      const api = installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const iframe = document.querySelector<HTMLIFrameElement>(
        `#${modalId} iframe`,
      )!;
      const frameWindow = stubIframeWindow(iframe);
      iframe.dispatchEvent(new Event('load'));
      const calls = vi.mocked(frameWindow.postMessage).mock.calls as never as unknown[][];
      const [offer, , transferred] = calls.at(-1)!;
      const decodedOffer = workshopTavernHostMessageCodec.decode(offer).data;
      if (decodedOffer.type !== 'ready') throw new TypeError('Expected offer');
      const childPort = (transferred as unknown as FakeMessagePort[])[0]!;
      const ready = new Promise<void>((resolve) => {
        childPort.addEventListener('message', (event) => {
          const decoded = workshopTavernHostMessageCodec.decode(
            (event as MessageEvent<unknown>).data,
          ).data;
          if (decoded.type === 'ready') resolve();
        });
      });
      childPort.start();
      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: decodedOffer.channelId,
        sessionNonce: decodedOffer.sessionNonce,
        type: 'handshake',
        actionId: decodedOffer.actionId,
      }));
      await ready;

      api.registerBridge(registration('release-2'));

      expect(stopped).toEqual(['stopped']);
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });

  it('releases modal document listeners before reinstalling the singleton UI', () => {
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    const removeEventListener = vi.spyOn(document, 'removeEventListener');
    try {
      installBridge();
      const api = installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      api.uninstall();
      api.registerBridge(registration('release-2'));

      expect(removeEventListener).toHaveBeenCalledWith(
        'keydown',
        expect.any(Function),
      );
      expect(document.querySelectorAll(`#${buttonId}`)).toHaveLength(1);
    } finally {
      removeEventListener.mockRestore();
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });
});
