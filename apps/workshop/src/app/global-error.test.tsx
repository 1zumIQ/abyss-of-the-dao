// @vitest-environment jsdom

import { act, fireEvent, within } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';

import WorkshopGlobalError from './global-error';

vi.mock('@/platform/observability/browser-reporter', () => ({
  reportWorkshopClientFailure: () => null,
}));

afterEach(() => {
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
});

it('renders the required global error document without exposing the error', () => {
  const markup = renderToStaticMarkup(
    <WorkshopGlobalError
      error={Object.assign(new Error('private root failure'), {
        digest: 'private-digest',
      })}
      reset={vi.fn()}
    />,
  );

  expect(markup).toContain('<html lang="en">');
  expect(markup).toContain('<body>');
  expect(markup).toContain('role="alert"');
  expect(markup).not.toMatch(/private root failure|private-digest/u);
});

it('uses the saved locale for the error document and diagnostic controls without the root provider', async () => {
  document.cookie = 'daoyuan.locale=zh; Path=/';
  const reset = vi.fn();
  const root = createRoot(document);
  try {
    await act(async () => {
      root.render(<WorkshopGlobalError error={new Error('private root failure')} reset={reset} />);
    });

    const page = within(document.body);
    expect(document.documentElement).toHaveAttribute('lang', 'zh');
    expect(page.getByRole('heading', { name: /工坊/u })).toBeInTheDocument();
    fireEvent.click(page.getByRole('button', { name: '重新尝试' }));
    expect(reset).toHaveBeenCalledOnce();
    fireEvent.click(page.getByText('诊断信息'));
    expect(page.getByRole('button', { name: '复制诊断信息' })).toBeEnabled();
  } finally {
    await act(() => root.unmount());
  }
});
