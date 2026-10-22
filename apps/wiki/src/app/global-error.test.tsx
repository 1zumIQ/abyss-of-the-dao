import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';

import WikiGlobalError from './global-error';

const reporter = vi.hoisted(() => ({ sendWikiClientFailure: vi.fn(async () => 'sent' as const) }));
vi.mock('@/platform/observability/client-failure', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/observability/client-failure')>(),
  sendWikiClientFailure: reporter.sendWikiClientFailure,
}));

afterEach(() => {
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  window.localStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('renders the required global error document without exposing the error', () => {
  const markup = renderToStaticMarkup(
    <WikiGlobalError
      error={Object.assign(new Error('private root failure'), { digest: 'private-digest' })}
      reset={vi.fn()}
    />,
  );

  expect(markup).toContain('<html lang="en">');
  expect(markup).toContain('role="alert"');
  expect(markup).not.toMatch(/private root failure|private-digest/u);
});

it('reports the root failure and offers retry and diagnostics in the saved locale', async () => {
  document.cookie = 'daoyuan.locale=zh; Path=/';
  const error = new Error('private root failure');
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reset = vi.fn();
  const root = createRoot(document);
  try {
    await act(async () => {
      root.render(<WikiGlobalError error={error} reset={reset} />);
    });

    const page = within(document.body);
    expect(document.documentElement).toHaveAttribute('lang', 'zh');
    expect(page.getByRole('heading', { name: /道渊 WIKI/u })).toBeInTheDocument();
    fireEvent.click(page.getByRole('button', { name: '重试' }));
    expect(reset).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('render_root failed'), error);
    });
    fireEvent.click(await page.findByText('诊断信息'));
    expect(page.getByRole('button', { name: '复制诊断信息' })).toBeEnabled();
    expect(page.queryByRole('switch')).not.toBeInTheDocument();
  } finally {
    await act(() => root.unmount());
  }
});

it('sends the root failure from its diagnostics when the user turns on reporting there', async () => {
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@sentry.example/42');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('private root failure');
  const root = createRoot(document);
  try {
    await act(async () => {
      root.render(<WikiGlobalError error={error} reset={vi.fn()} />);
    });

    const page = within(document.body);
    fireEvent.click(await page.findByText('Diagnostics'));
    const toggle = page.getByRole('switch', { name: 'Send diagnostics automatically' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(await page.findByText(/this error was sent/iu)).toBeVisible();
    expect(reporter.sendWikiClientFailure).toHaveBeenCalledExactlyOnceWith(error, 'render_root');
  } finally {
    await act(() => root.unmount());
  }
});
