/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ConfigurationError from './(consumer)/configurations/error';
import WorkshopAdministrationError from './(private)/admin/error';
import CreatePackageError from './(private)/create/error';
import AuthoringDashboardError from './(private)/dashboard/error';
import DraftEditorError from './(private)/drafts/error';
import WorkshopReviewError from './(private)/review/error';
import WorkshopError from './error';

function createSensitiveError(): Error {
  return Object.assign(
    new Error('sensitive database connection detail'),
    { digest: 'private-digest' },
  );
}

const cases: readonly {
  name: string;
  title: string;
  actionLabel: string;
  renderBoundary: (retry: () => void) => ReactElement;
}[] = [
  {
    name: 'Workshop root',
    title: '创意工坊暂时无法打开',
    actionLabel: '重新载入',
    renderBoundary: retry => (
      <WorkshopError error={createSensitiveError()} unstable_retry={retry} />
    ),
  },
  {
    name: 'configurations',
    title: '本地预览暂时无法显示',
    actionLabel: '重新尝试',
    renderBoundary: retry => (
      <ConfigurationError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'administration',
    title: '管理区暂时不可用',
    actionLabel: '重新读取',
    renderBoundary: retry => (
      <WorkshopAdministrationError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'create',
    title: '无法打开创建表单',
    actionLabel: '重试',
    renderBoundary: retry => (
      <CreatePackageError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'dashboard',
    title: '暂时无法打开创作中心',
    actionLabel: '重试',
    renderBoundary: retry => (
      <AuthoringDashboardError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'drafts',
    title: '草稿暂时无法打开',
    actionLabel: '重新读取',
    renderBoundary: retry => (
      <DraftEditorError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'review',
    title: '审核数据暂时不可用',
    actionLabel: '重新读取',
    renderBoundary: retry => (
      <WorkshopReviewError error={createSensitiveError()} reset={retry} />
    ),
  },
];

describe.each(cases)('$name route error', ({
  title,
  actionLabel,
  renderBoundary,
}) => {
  it('renders a safe accessible state and retries its own segment', async () => {
    const retry = vi.fn();
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(renderBoundary(retry));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(alert).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(alert).not.toHaveTextContent('sensitive database connection detail');
    expect(alert).not.toHaveTextContent('private-digest');

    fireEvent.click(screen.getByRole('button', { name: actionLabel }));

    expect(retry).toHaveBeenCalledOnce();
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ digest: 'private-digest' }),
    ));
  });
});
