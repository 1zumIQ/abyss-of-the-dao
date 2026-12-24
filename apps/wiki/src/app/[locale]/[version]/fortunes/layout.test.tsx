import { chromeMessages } from '@/app/composition/chrome-messages';
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import FortuneLayout from './layout';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => '/v52/fortunes',
}); });

describe('fortune route layout', () => {
  it('keeps the wiki navigation persistent while rendering page children', async () => {
    render(await FortuneLayout({
      children: <div>Fortune content</div>,
      params: Promise.resolve({ version: 'v52' }),
    }));

    expect(screen.getByRole('link', { name: chromeMessages.en.brand })).toBeInTheDocument();
    expect(screen.getByText('Fortune content')).toBeInTheDocument();
  });
});
