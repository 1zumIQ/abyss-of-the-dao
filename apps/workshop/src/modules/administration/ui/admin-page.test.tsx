/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { AdministrationPage } from './admin-page';

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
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
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('AdministrationPage', () => {
  it('keeps every governance destination visible on the content section', () => {
    render(
      <MobileShell
        tabs={[]}
        title="管理中心"
        linkComponent={TestLink}
      >
        <AdministrationPage
          lead="管理区说明"
          section="packages"
          title="内容管理"
        >
          <p>管理区内容</p>
        </AdministrationPage>
      </MobileShell>,
    );

    expect(document.querySelector('.c-mobile-topbar__title')).toHaveTextContent('内容管理');

    const navigation = screen.getByRole('navigation', { name: '管理区导航' });
    const contentLink = within(navigation).getByRole('link', { name: '内容管理' });

    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(contentLink).toHaveAttribute('aria-current', 'page');
    const publisherLink = within(navigation).getByRole('link', { name: '发布者管理' });
    const cardManifestLink = within(navigation).getByRole('link', { name: '卡片清单' });
    expect(publisherLink).toHaveAttribute('href', '/workshop/admin/publishers');
    expect(cardManifestLink).toHaveAttribute('href', '/workshop/admin/card-manifests');

    for (const link of [contentLink, publisherLink, cardManifestLink]) {
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    expect(screen.getByRole('link', { name: '审核工作台' }))
      .toHaveAttribute('data-prefetch', 'false');
  });
});
