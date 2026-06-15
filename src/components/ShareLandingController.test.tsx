import { render, waitFor } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { ShareLandingController } from './ShareLandingController';

const pushMock = jest.fn();
const replaceStateSpy = jest.spyOn(window.history, 'replaceState');
const toastMock = jest.fn();
const MODAL_NAVIGATION_OPTIONS = { scroll: false };

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

function requireMockInvocationOrder(order: number | undefined, callDescription: string): number {
  if (typeof order !== 'number') {
    throw new Error(`Expected ${callDescription} to have an invocation order`);
  }
  return order;
}

function lastCleanUrlReplaceOrder(path: string): number {
  let order: number | undefined;

  replaceStateSpy.mock.calls.forEach((call, index) => {
    if (call[0] === null && call[1] === '' && call[2] === path) {
      order = replaceStateSpy.mock.invocationCallOrder[index];
    }
  });

  return requireMockInvocationOrder(order, `replaceState(null, '', '${path}')`);
}

function lastPushOrder(path: string): number {
  let order: number | undefined;

  pushMock.mock.calls.forEach((call, index) => {
    if (call[0] === path) {
      order = pushMock.mock.invocationCallOrder[index];
    }
  });

  return requireMockInvocationOrder(order, `push('${path}')`);
}

function waitForEffects() {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

describe('ShareLandingController', () => {
  beforeEach(() => {
    pushMock.mockClear();
    toastMock.mockClear();
    replaceStateSpy.mockClear();
    window.history.replaceState({}, '', '/v51');
    stubGlobal(
      'fetch',
      jest.fn(async () => {
        throw new Error('Unexpected fetch');
      }),
    );
  });

  afterEach(() => {
    unstubAllGlobals();
  });

  it('cleans the background URL synchronously before pushing a short-share modal route', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          name: '林若悠',
          version: 'v49',
          rev: 2,
          message: '这段很关键',
          fragment: '功法/能力：空明幻体',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<ShareLandingController onToast={toastMock} />);

    const modalPath = '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz';

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(modalPath, MODAL_NAVIGATION_OPTIONS));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(lastCleanUrlReplaceOrder('/v51')).toBeLessThan(lastPushOrder(modalPath));
    expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json');
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('navigates once for a successful short share under StrictMode', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          name: '林若悠',
          version: 'v49',
          rev: 2,
          message: '这段很关键',
          fragment: '功法/能力：空明幻体',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <StrictMode>
        <ShareLandingController onToast={toastMock} />
      </StrictMode>,
    );

    const modalPath = '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz';

    await waitFor(() => expect(pushMock).toHaveBeenCalledTimes(1));
    expect(pushMock).toHaveBeenCalledWith(modalPath, MODAL_NAVIGATION_OPTIONS);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json');
  });

  it('cleans the background URL synchronously before pushing a direct-share modal route', async () => {
    window.history.pushState(
      {},
      '',
      '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    );

    render(<ShareLandingController onToast={toastMock} />);

    const modalPath =
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB';

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(modalPath, MODAL_NAVIGATION_OPTIONS));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(lastCleanUrlReplaceOrder('/v51')).toBeLessThan(lastPushOrder(modalPath));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not clear retryable short-share URLs', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockRejectedValueOnce(new Error('temporary outage'));

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.search).toBe('?share=frag123xyz');
  });

  it('keeps retryable non-OK short-share URLs intact', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    jest.mocked(fetch).mockResolvedValueOnce(new Response('temporary outage', { status: 500 }));

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.search).toBe('?share=frag123xyz');
  });

  it('ignores short-share params on detail routes', async () => {
    const detailPath = '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
    window.history.pushState({}, '', `${detailPath}?share=frag123xyz`);

    render(<ShareLandingController onToast={toastMock} />);

    await waitForEffects();
    expect(fetch).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', detailPath);
    expect(window.location.search).toBe('?share=frag123xyz');
  });

  it('ignores direct-share params on detail routes', async () => {
    const detailPath = '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
    window.history.pushState(
      {},
      '',
      `${detailPath}?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB`,
    );

    render(<ShareLandingController onToast={toastMock} />);

    await waitForEffects();
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', detailPath);
    expect(window.location.search).toBe(
      '?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    );
  });

  it('handles expired short links as a terminal toast without modal navigation', async () => {
    window.history.pushState({}, '', '/v51?share=expired1');
    jest.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'Share expired',
          expired: true,
        }),
        { status: 410, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<ShareLandingController onToast={toastMock} />);

    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('分享链接已过期'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
  });

  it('does not navigate twice under StrictMode', async () => {
    window.history.pushState({}, '', '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49');

    render(
      <StrictMode>
        <ShareLandingController onToast={toastMock} />
      </StrictMode>,
    );

    await waitFor(() => expect(pushMock).toHaveBeenCalledTimes(1));
    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
  });

  it('renders no visible UI', () => {
    const { container } = render(<ShareLandingController onToast={toastMock} />);

    expect(container).toBeEmptyDOMElement();
  });
});
