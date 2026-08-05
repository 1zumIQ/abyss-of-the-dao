import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import LoreRoutesLayout from './layout';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => '/v52/lore',
}); });

describe('lore route layout', () => {
  it('renders the persistent header and main shell around child routes', async () => {
    render(await LoreRoutesLayout({
      children: <div>Lore content</div>,
      params: Promise.resolve({ version: 'v52' }),
    }));

    expect(screen.getByText('《道渊》WIKI')).toBeInTheDocument();
    expect(screen.getByRole('main', { name: '设定集' })).toHaveClass(
      'c-character-detail',
      'c-lore-page',
    );
    expect(screen.getByText('Lore content')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
