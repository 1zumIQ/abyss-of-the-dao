import { render, screen } from '@testing-library/react';
import FortuneLayout from './layout';

jest.mock('next/navigation', () => ({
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

    expect(screen.getByText('《道渊》WIKI')).toBeInTheDocument();
    expect(screen.getByRole('main', { name: '气运库' })).toHaveClass('c-character-detail');
    expect(screen.getByRole('heading', { name: '气运库' })).toBeInTheDocument();
    expect(screen.getByText('Fortune content')).toBeInTheDocument();
  });
});
