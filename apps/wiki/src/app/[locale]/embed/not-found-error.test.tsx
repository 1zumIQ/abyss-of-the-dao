import { translate } from '@daoyuan/i18n/core';
import {
  createEmbedCloseMessage,
  createEmbedErrorMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
  type IframeToParentEmbedMessage,
} from '@daoyuan/modal/embed/protocol/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '@/app/composition/route-messages';

import EmbedError from './error';
import EmbedNotFound from './not-found';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const closeDetails = translate(modalMessages, 'en', 'closeDetails');

// The host page is the boundary: the embed speaks to it through `window.parent.postMessage`.
const originalParent = Object.getOwnPropertyDescriptor(window, 'parent')!;
const postMessage = vi.fn();

beforeEach(() => {
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } as unknown as Window });
  // The embed error boundary logs the failure it reports.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  Object.defineProperty(window, 'parent', originalParent);
  postMessage.mockReset();
  vi.restoreAllMocks();
});

const posted = (message: IframeToParentEmbedMessage) => [encodeDaoyuanEmbedMessage(message), '*'];

const renderError = (retry = vi.fn()) => render(<EmbedError error={new Error('boom')} unstable_retry={retry} />);

describe.each([
  { state: 'not-found', path: '/embed/not-found', title: t('embedNotFound'), renderState: () => render(<EmbedNotFound />) },
  { state: 'error', path: '/embed/error', title: t('embedUnavailable'), renderState: () => renderError() },
])('the embed $state state', ({ path, title, renderState }) => {
  it('shows its dialog and tells the host page its path', () => {
    renderState();

    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
    expect(postMessage).toHaveBeenCalledWith(...posted(createEmbedRouteChangeMessage(path)));
  });

  it('asks the host page to close the embed from its close button', async () => {
    const user = userEvent.setup();
    renderState();

    await user.click(within(screen.getByRole('dialog', { name: title })).getByRole('button', { name: closeDetails }));

    expect(postMessage).toHaveBeenCalledWith(...posted(createEmbedCloseMessage()));
  });
});

describe('the embed error state', () => {
  it('reports the failure to the host page', () => {
    renderError();

    expect(postMessage).toHaveBeenCalledWith(...posted(createEmbedErrorMessage('Wiki embed failed', '/embed/error')));
  });

  it('carries diagnostics for the embed render operation', async () => {
    renderError();

    // The disclosure's own words are @daoyuan/ui's unexported copy; its report names the Wiki's operation.
    await waitFor(() => {
      expect(within(screen.getByRole('dialog', { name: t('embedUnavailable') })).getByRole('group'))
        .toHaveTextContent('render_embed');
    });
  });

  it('retries the route', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    renderError(retry);

    await user.click(screen.getByRole('button', { name: t('retry') }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
