/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopShell } from './WorkshopShell';

vi.mock('./WorkshopHeader', () => ({
  WorkshopHeader: () => <header>创意工坊导航</header>,
}));

vi.mock('./WorkshopMobileShell', () => ({
  WorkshopMobileShell: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

describe('WorkshopShell', () => {
  it('keeps global navigation in the header without rendering a page footer', () => {
    render(
      <WorkshopShell>
        <p>页面内容</p>
      </WorkshopShell>,
    );

    expect(screen.getByRole('banner')).toHaveTextContent('创意工坊导航');
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('页面内容');
    expect(main).toHaveAttribute('id', 'workshop-main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('link', { name: '跳到主要内容' }))
      .toHaveAttribute('href', '#workshop-main-content');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });
});
