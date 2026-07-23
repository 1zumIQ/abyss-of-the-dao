/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AdministrationPage } from './admin-page';

describe('AdministrationPage', () => {
  it('keeps every governance destination visible on the content section', () => {
    render(
      <AdministrationPage
        lead="管理区说明"
        section="packages"
        title="内容管理"
      >
        <p>管理区内容</p>
      </AdministrationPage>,
    );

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
