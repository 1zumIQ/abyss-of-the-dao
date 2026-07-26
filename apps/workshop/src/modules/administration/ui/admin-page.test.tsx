/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { AdministrationPage } from './admin-page';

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
    expect(document.querySelector('.c-page-head')).toHaveClass('c-page-head--landing');

    const navigation = screen.getByRole('navigation', { name: '管理区导航' });
    const contentLink = within(navigation).getByRole('link', { name: '内容管理' });

    expect(contentLink).toHaveAttribute('href', '/workshop/admin/packages');
    expect(contentLink).toHaveAttribute('aria-current', 'page');
    expect(within(navigation).getByRole('link', { name: '发布者管理' }))
      .toHaveAttribute('href', '/workshop/admin/publishers');
    expect(within(navigation).getByRole('link', { name: '卡片清单' }))
      .toHaveAttribute('href', '/workshop/admin/card-manifests');
  });
});
