/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { workshopShellTestNavigation } from './__fixtures__/navigation';
import { WorkshopShell } from './WorkshopShell';

vi.mock('next/navigation', () => ({ usePathname: () => '/workshop', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

vi.mock('./Header', () => ({
  Header: () => <header>Workshop navigation</header>,
}));

vi.mock('./WorkshopMobileShell', () => ({
  WorkshopMobileShell: ({ children }: { children?: React.ReactNode }) => (
    <section aria-label="Workshop responsive shell">{children}</section>
  ),
}));

describe('WorkshopShell', () => {
  it('keeps global navigation in the header without rendering a page footer', () => {
    render(
      <WorkshopShell reportingAvailable={false} navigation={workshopShellTestNavigation('/workshop')}>
        <p>Page content</p>
      </WorkshopShell>,
    );

    const shell = screen.getByRole('region', { name: 'Workshop responsive shell' });
    expect(within(shell).getByRole('banner')).toHaveTextContent('Workshop navigation');
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('Page content');
    expect(main).toHaveAttribute('id', 'workshop-main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('link', { name: "Skip to main content" }))
      .toHaveAttribute('href', '#workshop-main-content');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });
});
