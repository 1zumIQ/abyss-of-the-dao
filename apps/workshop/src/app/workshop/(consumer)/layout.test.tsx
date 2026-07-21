/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import WorkshopConsumerLayout from './layout';

const lifecycle = vi.hoisted(() => ({
  mounted: vi.fn(),
  unmounted: vi.fn(),
}));

vi.mock('@/modules/local-preview/ui/session', async () => {
  const { useEffect } = await import('react');
  return {
    WorkshopPreviewProvider: ({ children }: Readonly<{ children: ReactNode }>) => {
      useEffect(() => {
        lifecycle.mounted();
        return () => lifecycle.unmounted();
      }, []);
      return <div data-testid="preview-provider">{children}</div>;
    },
  };
});

vi.mock('@/modules/local-preview/ui/panel', () => ({
  WorkshopPreviewPanel: () => <aside aria-label="共享预览面板" />,
}));

describe('WorkshopConsumerLayout', () => {
  it('keeps one provider across child navigation and destroys it on layout exit', () => {
    const rendered = render(
      <WorkshopConsumerLayout><p>目录</p></WorkshopConsumerLayout>,
    );

    expect(screen.getByTestId('preview-provider')).toContainElement(
      screen.getByText('目录'),
    );
    expect(screen.getByRole('complementary', { name: '共享预览面板' }))
      .toBeInTheDocument();
    expect(lifecycle.mounted).toHaveBeenCalledTimes(1);

    rendered.rerender(
      <WorkshopConsumerLayout><p>发布者</p></WorkshopConsumerLayout>,
    );
    expect(screen.getByText('发布者')).toBeInTheDocument();
    expect(lifecycle.mounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.unmounted).not.toHaveBeenCalled();

    rendered.unmount();
    expect(lifecycle.unmounted).toHaveBeenCalledTimes(1);
  });
});
