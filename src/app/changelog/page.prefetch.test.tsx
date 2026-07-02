import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ChangelogPage from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
}));

jest.mock('next/link', () => {
  const React = jest.requireActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      as: displayHref,
      prefetch,
      onNavigate: _onNavigate,
      scroll: _scroll,
      children,
      ...props
    }: {
      href: string;
      as?: string;
      prefetch?: boolean | null;
      onNavigate?: unknown;
      scroll?: unknown;
      children?: ReactNode;
    }) => React.createElement('a', {
      href: displayHref ?? href,
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
  };
});

jest.mock('@/components/ChangelogTimeline', () => ({
  ChangelogTimeline: () => <div data-testid="changelog-timeline" />,
}), { virtual: true });

jest.mock('../../components/ChangelogTimeline', () => ({
  ChangelogTimeline: () => <div data-testid="changelog-timeline" />,
}));

describe('ChangelogPage prefetching', () => {
  it('prefetches top navigation links only after user intent', () => {
    render(<ChangelogPage />);

    for (const name of ['主页', '人物列表', '设定集', 'Changelog']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    const loreLink = screen.getByRole('link', { name: '设定集' });
    fireEvent.mouseEnter(loreLink);

    expect(loreLink).toHaveAttribute('data-prefetch', 'null');
  });
});
