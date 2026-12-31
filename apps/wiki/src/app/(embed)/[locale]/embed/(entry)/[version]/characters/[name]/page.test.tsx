import {
  createEmbedCloseMessage,
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
  type IframeToParentEmbedMessage,
} from '@daoyuan/embed/protocol/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as wikiModalMessages } from '@/features/modal/messages';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';

import CharacterEmbedPage from './page';

// Alias redirects and not-found names are shared with the standalone and Modal routes: see character-detail-routes.test.tsx.

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  });
});

// The host page is the boundary: the embed speaks to it through `window.parent.postMessage`.
const originalParent = Object.getOwnPropertyDescriptor(window, 'parent')!;
const postMessage = vi.fn();
const posted = (message: IframeToParentEmbedMessage) => [encodeDaoyuanEmbedMessage(message), '*'];

beforeEach(() => {
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } as unknown as Window });
  // Applause and sharing probes stay in flight; the entry needs none of them.
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  window.localStorage.clear();
});

afterEach(() => {
  Object.defineProperty(window, 'parent', originalParent);
  postMessage.mockReset();
  vi.unstubAllGlobals();
});

function renderEmbed(route: ReactNode) {
  return render(
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion="v51">
        <ModalInteractionProvider>{route}</ModalInteractionProvider>
      </UserPreferencesProvider>
    </NuqsAdapter>,
  );
}

describe('CharacterEmbedPage', () => {
  it('opens the character Modal and tells the host page its canonical path', async () => {
    renderEmbed(await CharacterEmbedPage({ params: Promise.resolve({ version: 'v51', name: encodeURIComponent('林若悠') }) }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href')))
      .toContainEqual(expect.stringMatching(/^\/v51\/(?:characters|lore)\//u));
    expect(postMessage).toHaveBeenCalledWith(...posted(createEmbedRouteChangeMessage('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0')));
  });

  it('shows a character missing from the version and closes through the host page', async () => {
    const user = userEvent.setup();
    renderEmbed(await CharacterEmbedPage({ params: Promise.resolve({ version: 'v49', name: '璃宫花火' }) }));

    const dialog = await screen.findByRole('dialog', { name: '璃宫花火' });
    expect(within(dialog).getByRole('status')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: translate(wikiModalMessages, 'en', 'detailVersion') })).toHaveTextContent('4.9');
    await user.click(within(dialog).getByRole('button', { name: translate(modalMessages, 'en', 'closeDetails') }));

    expect(postMessage).toHaveBeenCalledWith(...posted(createEmbedCloseMessage()));
  });
});
