import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import FortuneLayout from './layout';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  usePathname: () => '/v52/fortunes',
}));

describe('fortune route layout', () => {
  it('wraps the fortune page with wiki navigation and detail-style reader chrome', async () => {
    render(await FortuneLayout({
      children: <div>Fortune content</div>,
      params: Promise.resolve({ version: 'v52' }),
    }));

    await screen.findByRole('searchbox', { name: '搜索气运' });

    expect(screen.getByText('《道渊》WIKI')).toBeInTheDocument();
    expect(screen.getByRole('main', { name: '气运库' })).toHaveClass('c-character-detail');
    expect(screen.getByRole('heading', { name: '气运库' })).toBeInTheDocument();
    expect(screen.getByText('Fortune content')).toBeInTheDocument();
  });

  it('renders a sticky directory sidebar and reader panel in a shell grid', async () => {
    const { container } = render(await FortuneLayout({
      children: <div>Fortune content</div>,
      params: Promise.resolve({ version: 'v52' }),
    }));

    await screen.findByRole('searchbox', { name: '搜索气运' });

    const shell = container.querySelector('.c-character-detail__shell');
    expect(shell).toHaveClass('c-fortune-page__shell');

    expect(container.querySelector('.c-fortune-directory')).toBeInTheDocument();
    expect(container.querySelector('.c-fortune-page__reader')).toHaveClass('c-character-detail__reader-panel');
  });
});
