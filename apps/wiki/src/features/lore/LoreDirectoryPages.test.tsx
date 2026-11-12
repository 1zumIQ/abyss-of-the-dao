import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LoreSearchResultsPage } from "./LoreDirectoryPages";
import { builtinLoreSource } from "./lore-source";

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children?: ReactNode;
    href: string;
    prefetch?: boolean | null;
  }) => <a href={href} {...props}>{children}</a>,
  useLinkStatus: () => ({ pending: false }),
}));

describe('LoreSearchResultsPage', () => {
  it('renders each keyword once when source metadata contains duplicates', () => {
    render(
      <LoreSearchResultsPage
        source={builtinLoreSource('v53')}
        entries={[{
          id: 285,
          category: '其它底层机制',
          title: '玄天界动态人物相遇',
          keys: ['城池', '游历', '城池', '游历'],
        }]}
        totalCount={1}
        query="城池"
        state="ready"
        isUpdating={false}
        errorRecoverable
        isRetrying={false}
        onRetry={vi.fn()}
        onReload={vi.fn()}
      />,
    );

    const keywords = screen.getByLabelText("玄天界动态人物相遇 keywords");
    expect(within(keywords).getAllByText('城池')).toHaveLength(1);
    expect(within(keywords).getAllByText('游历')).toHaveLength(1);
  });
});
