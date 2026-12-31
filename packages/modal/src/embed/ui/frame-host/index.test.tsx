import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import {
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
  type DaoyuanEmbedMessage,
} from '@daoyuan/embed/protocol/messages';

import { EmbedFrameHost } from './index';

const src = '/embed/vws/characters/0198c0de-0000-7000-8000-000000000001';
const clock = installEffectTestClock();

function renderHost(loading?: string) {
  const onClose = vi.fn();
  const onUnavailable = vi.fn();
  render(<EmbedFrameHost src={src} title="林雪" loading={loading} onClose={onClose} onUnavailable={onUnavailable} />, { wrapper: clock.Provider });
  const frame = screen.getByTitle<HTMLIFrameElement>('林雪');
  return { frame, onClose, onUnavailable };
}

function post(
  message: DaoyuanEmbedMessage,
  source: MessageEventSource | null,
  origin = window.location.origin,
): void {
  fireEvent(window, new MessageEvent('message', { data: encodeDaoyuanEmbedMessage(message), origin, source }));
}

describe('EmbedFrameHost', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('frames the same-origin embed with the host theme and a restricted sandbox', () => {
    document.documentElement.dataset.theme = 'light';
    const { frame } = renderHost();
    delete document.documentElement.dataset.theme;

    const url = new URL(frame.getAttribute('src')!, window.location.origin);
    expect(url.pathname).toBe(src);
    expect(url.searchParams.get('theme')).toBe('light');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame.getAttribute('sandbox')?.split(' ')).not.toContain('allow-top-navigation');
    expect(frame).toHaveFocus();
  });

  it('closes when its frame asks to', () => {
    const { frame, onClose, onUnavailable } = renderHost();

    post(createEmbedCloseMessage(), frame.contentWindow);

    expect(onClose).toHaveBeenCalledOnce();
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it.each([
    ['a message from another origin', (frame: HTMLIFrameElement) => post(
      createEmbedCloseMessage(), frame.contentWindow, 'https://elsewhere.example',
    )],
    ['a message from another window', () => post(createEmbedCloseMessage(), window)],
    ['a message without a source', () => post(createEmbedCloseMessage(), null)],
    ['a parent-to-frame message', (frame: HTMLIFrameElement) => post(createEmbedCloseRequestMessage(), frame.contentWindow)],
    ['an undecodable message', (frame: HTMLIFrameElement) => window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', type: 'close' },
      origin: window.location.origin,
      source: frame.contentWindow,
    }))],
  ])('ignores %s', (_case, send) => {
    const { frame, onClose, onUnavailable } = renderHost();

    send(frame);

    expect(onClose).not.toHaveBeenCalled();
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it.each([
    ['reports an error', createEmbedErrorMessage('Wiki embed failed', '/embed/error'), 'page-error'],
    ['reaches the not-found route', createEmbedRouteChangeMessage('/embed/not-found'), 'not-found'],
    ['reaches the error route', createEmbedRouteChangeMessage('/embed/error'), 'page-error'],
  ])('says why the embed is unavailable when it %s', (_case, message, reason) => {
    const { frame, onClose, onUnavailable } = renderHost();

    post(message, frame.contentWindow);

    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith(reason);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps showing an entry route and asks the ready frame to focus its dialog', () => {
    const { frame, onUnavailable } = renderHost('Loading');
    const postMessage = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {
      expect(frame).toHaveFocus();
    });
    expect(frame).not.toHaveFocus();

    post(createEmbedReadyMessage(), frame.contentWindow);
    post(createEmbedRouteChangeMessage('/vws/characters/0198c0de-0000-7000-8000-000000000001'), frame.contentWindow);

    expect(postMessage).toHaveBeenCalledWith(
      encodeDaoyuanEmbedMessage(createEmbedFocusRequestMessage()),
      window.location.origin,
    );
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it('reveals the warmed document without stealing focus or starting a second frame', () => {
    const close = vi.fn();
    const host = (warming: boolean) => <EmbedFrameHost src={src} title="林雪" warming={warming}
      loading="Loading" onClose={close} onUnavailable={vi.fn()} />;
    const view = render(host(true), { wrapper: clock.Provider });
    const frame = screen.getByTitle<HTMLIFrameElement>('林雪');
    post(createEmbedReadyMessage(), frame.contentWindow);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(frame).not.toBeVisible();
    expect(frame).not.toHaveFocus();
    expect(close).not.toHaveBeenCalled();

    view.rerender(host(false));
    expect(frame).toBeVisible();
    expect(frame).toHaveFocus();
  });

  it('reports a frame that never becomes ready as unavailable', async () => {
    const { onUnavailable } = renderHost();

    await clock.advance(14_999);
    expect(onUnavailable).not.toHaveBeenCalled();
    await clock.advance(1);

    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith('ready-timeout');
  });

  it('closes on Escape and returns focus to its opener', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const view = render(<EmbedFrameHost src={src} title="林雪" onClose={onClose} onUnavailable={vi.fn()} />, { wrapper: clock.Provider });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();

    view.unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
