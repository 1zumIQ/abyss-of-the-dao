import { chromeMessages } from '@/app/composition/chrome-messages';
import { act, screen } from '@testing-library/react';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoreRoutesLayout from './layout';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => '/v52/lore',
}); });

describe('lore route layout', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it('renders the persistent header and main shell around child routes', async () => {
    render(<LocaleProvider>{await LoreRoutesLayout({
      children: <div>Lore content</div>,
      params: Promise.resolve({ version: 'v52' }),
    })}</LocaleProvider>);

    expect(screen.getByRole('link', { name: chromeMessages.en.brand })).toBeInTheDocument();
    expect(screen.getByRole('main', { name: "Lore" })).toBeInTheDocument();
    expect(screen.getByText('Lore content')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => setClientLocale('zh'));
    expect(screen.getByRole('main', { name: '设定集' })).toBeInTheDocument();
  });
});
