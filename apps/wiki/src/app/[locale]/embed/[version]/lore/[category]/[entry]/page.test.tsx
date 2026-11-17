import { translate } from '@daoyuan/i18n/core';
import {
  createEmbedRouteChangeMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/modal/embed/protocol/messages';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as modalMessages } from '@/features/modal/messages';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';

import LoreEmbedPage from './page';

// Showing an entry and the unknown-version 404 are shared with the standalone and Modal routes: see lore-entry-routes.test.tsx.

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    usePathname: vi.fn(() => window.location.pathname),
    useSearchParams: () => new URLSearchParams(window.location.search),
  });
});

const realmEntryPath = '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';

// The host page is the boundary: the embed speaks to it through `window.parent.postMessage`.
const originalParent = Object.getOwnPropertyDescriptor(window, 'parent')!;
const postMessage = vi.fn();

beforeEach(() => {
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } as unknown as Window });
  window.sessionStorage.clear();
});

afterEach(() => {
  Object.defineProperty(window, 'parent', originalParent);
  postMessage.mockReset();
});

async function renderRealmEntry() {
  render(
    <ModalInteractionProvider>
      {await LoreEmbedPage({
        params: Promise.resolve({ version: 'v51', category: encodeURIComponent('境界体系'), entry: '10-%E5%A2%83%E7%95%8C' }),
      })}
    </ModalInteractionProvider>,
  );
  return screen.findByRole('dialog', { name: '境界' });
}

describe('LoreEmbedPage', () => {
  it('tells the host page the entry’s canonical path', async () => {
    await renderRealmEntry();

    expect(postMessage).toHaveBeenCalledWith(encodeDaoyuanEmbedMessage(createEmbedRouteChangeMessage(realmEntryPath)), '*');
  });

  it('links the entry’s Wiki page in a new tab', async () => {
    const dialog = await renderRealmEntry();

    const wikiLink = within(dialog).getByRole('link', { name: translate(modalMessages, 'en', 'openInWiki') });
    expect(wikiLink).toHaveAttribute('href', realmEntryPath);
    expect(wikiLink).toHaveAttribute('target', '_blank');
  });
});
