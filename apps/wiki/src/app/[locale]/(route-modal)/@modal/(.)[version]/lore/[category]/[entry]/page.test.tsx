import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as modalMessages } from '@/features/modal/messages';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';

import ModalLorePage from './page';

// Showing an entry and the unknown-version 404 are shared with the standalone and embed routes: see lore-entry-routes.test.tsx.

const t = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

describe('intercepted lore modal route', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('offers none of the character Modal’s share or sequence actions', async () => {
    render(
      <ModalInteractionProvider>
        {await ModalLorePage({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) })}
      </ModalInteractionProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: '境界' });
    for (const action of ['share', 'previousCharacterButton', 'nextCharacterButton'] as const) {
      expect(within(dialog).queryByRole('button', { name: t(action) })).toBeNull();
    }
  });
});
