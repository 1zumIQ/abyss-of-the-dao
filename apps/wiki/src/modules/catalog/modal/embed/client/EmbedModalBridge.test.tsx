import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { render } from '@testing-library/react';
import {
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import { EmbedModalBridge } from '@daoyuan/catalog/embed/ui/modal-bridge';

const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');
const nonParentMessageSource = { postMessage: vi.fn() } as unknown as MessageEventSource;

function installParentPostMessage(postMessage: Mock): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage } as unknown as Window,
  });
}

function dispatchEmbedMessage(data: unknown, source?: MessageEventSource | null): void {
  window.dispatchEvent(new MessageEvent('message', { data, source }));
}

describe('EmbedModalBridge', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    document.body.innerHTML = '';
  });

  it('posts ready on mount and route-change when the canonical path changes', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    const { rerender } = render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <div role="dialog" tabIndex={-1}>林雪</div>
      </EmbedModalBridge>,
    );

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      encodeDaoyuanEmbedMessage(createEmbedReadyMessage()),
      '*',
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      encodeDaoyuanEmbedMessage(
        createEmbedRouteChangeMessage('/v52/characters/%E6%9E%97%E9%9B%AA'),
      ),
      '*',
    );

    rerender(
      <EmbedModalBridge canonicalPath="/v52/lore/%E5%A2%83%E7%95%8C/1-%E5%A2%83%E7%95%8C">
        <div role="dialog" tabIndex={-1}>境界</div>
      </EmbedModalBridge>,
    );

    expect(postMessage).toHaveBeenCalledTimes(3);
    expect(postMessage).toHaveBeenLastCalledWith(
      encodeDaoyuanEmbedMessage(
        createEmbedRouteChangeMessage('/v52/lore/%E5%A2%83%E7%95%8C/1-%E5%A2%83%E7%95%8C'),
      ),
      '*',
    );
  });

  it('posts close only for validated close requests from the parent window', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <div role="dialog" tabIndex={-1}>林雪</div>
      </EmbedModalBridge>,
    );
    postMessage.mockClear();

    dispatchEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()));
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()),
      nonParentMessageSource,
    );
    dispatchEmbedMessage({ source: 'daoyuan-embed', type: 'close-request', version: 2 }, window.parent);
    dispatchEmbedMessage({
      schemaVersion: 3,
      data: createEmbedCloseRequestMessage(),
    }, window.parent);
    dispatchEmbedMessage(
      { source: 'daoyuan-embed', type: 'close-request', version: 1, payload: { html: '<b />' } },
      window.parent,
    );
    dispatchEmbedMessage({ source: 'evil', type: 'close-request', version: 1 }, window.parent);
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()),
      window.parent,
    );

    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledWith(
      encodeDaoyuanEmbedMessage(createEmbedCloseMessage()),
      '*',
    );
  });

  it('focuses the modal dialog only for validated focus requests from the parent window', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    const { getByRole } = render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <div role="dialog" tabIndex={-1}>林雪</div>
      </EmbedModalBridge>,
    );
    const dialog = getByRole('dialog');
    const focusSpy = vi.spyOn(dialog, 'focus');

    dispatchEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()));
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
      nonParentMessageSource,
    );
    dispatchEmbedMessage({ source: 'daoyuan-embed', type: 'focus-request', version: 1, payload: { extra: true } }, window.parent);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
      window.parent,
    );
    expect(focusSpy).toHaveBeenCalledTimes(2);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('removes its message listener on unmount', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    const { unmount } = render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <div role="dialog" tabIndex={-1}>林雪</div>
      </EmbedModalBridge>,
    );
    postMessage.mockClear();

    unmount();
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()),
      window.parent,
    );

    expect(postMessage).not.toHaveBeenCalled();
  });
});
