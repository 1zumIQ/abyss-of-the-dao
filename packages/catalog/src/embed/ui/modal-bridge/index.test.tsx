import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import {
  EmbedModalBridge,
  postEmbedError,
} from './index';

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

  it('announces readiness and canonical route changes', () => {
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
      <EmbedModalBridge canonicalPath="/workshop/embed/packages/dlc%3Adaoyuan.cloud/releases/1.0.0/entries/entry_1">
        <div role="dialog" tabIndex={-1}>云海访客</div>
      </EmbedModalBridge>,
    );

    expect(postMessage).toHaveBeenCalledTimes(3);
    expect(postMessage).toHaveBeenLastCalledWith(
      encodeDaoyuanEmbedMessage(createEmbedRouteChangeMessage(
        '/workshop/embed/packages/dlc%3Adaoyuan.cloud/releases/1.0.0/entries/entry_1',
      )),
      '*',
    );
  });

  it('does not duplicate lifecycle announcements during strict effect replay', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    render(
      <StrictMode>
        <EmbedModalBridge canonicalPath="/workshop/embed/packages/example">
          <div role="dialog" tabIndex={-1}>Workshop</div>
        </EmbedModalBridge>
      </StrictMode>,
    );

    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      encodeDaoyuanEmbedMessage(createEmbedReadyMessage()),
      '*',
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      encodeDaoyuanEmbedMessage(
        createEmbedRouteChangeMessage('/workshop/embed/packages/example'),
      ),
      '*',
    );
  });

  it('accepts close and focus requests only from the parent window', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    const { getByRole } = render(
      <EmbedModalBridge canonicalPath="/v52/characters/%E6%9E%97%E9%9B%AA">
        <div role="dialog" tabIndex={-1}>林雪</div>
      </EmbedModalBridge>,
    );
    const dialog = getByRole('dialog');
    postMessage.mockClear();

    dispatchEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()));
    dispatchEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()));
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedCloseRequestMessage()),
      nonParentMessageSource,
    );
    dispatchEmbedMessage(
      encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
      nonParentMessageSource,
    );
    for (const data of [
      { source: 'daoyuan-embed', type: 'close-request', version: 2 },
      { schemaVersion: 3, data: createEmbedCloseRequestMessage() },
      { source: 'evil', type: 'close-request', version: 1 },
    ]) dispatchEmbedMessage(data, window.parent);
    expect(dialog).not.toHaveFocus();
    expect(postMessage).not.toHaveBeenCalled();

    dispatchEmbedMessage(
      { source: 'daoyuan-embed', type: 'focus-request', version: 1, payload: { extra: true } },
      window.parent,
    );
    expect(dialog).toHaveFocus();
    dialog.blur();
    dispatchEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()), window.parent);
    expect(dialog).toHaveFocus();

    dispatchEmbedMessage(
      { source: 'daoyuan-embed', type: 'close-request', version: 1, payload: { html: '<b />' } },
      window.parent,
    );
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

  it('reports application errors through the same protocol', () => {
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    postEmbedError('Workshop modal failed', '/workshop/embed/error');

    expect(postMessage).toHaveBeenCalledWith(
      encodeDaoyuanEmbedMessage(
        createEmbedErrorMessage('Workshop modal failed', '/workshop/embed/error'),
      ),
      '*',
    );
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
