import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MarkdownSection } from './CharacterDetailContent';

jest.mock('next/link', () => {
  const React = jest.requireActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      'data-prefetch': String(prefetch),
      ...props,
    }, children),
  };
});

describe('MarkdownSection detail route prefetching', () => {
  it('fully prefetches generated character detail links', () => {
    render(
      <MarkdownSection
        value="相关人物：乔梦玉"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[
          {
            terms: ['乔梦玉'],
            href: '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
          },
        ]}
      />,
    );

    expect(screen.getByRole('link', { name: '乔梦玉' })).toHaveAttribute('data-prefetch', 'true');
  });
});
