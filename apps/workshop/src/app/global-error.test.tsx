// @vitest-environment jsdom

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { act, fireEvent, within } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { messages } from '@/app/workshop/_lib/application-messages';

import WorkshopGlobalError from './global-error';

const reporter = vi.hoisted(() => ({ sendWorkshopClientFailure: vi.fn(async () => 'sent' as const) }));
vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: () => null,
  sendWorkshopClientFailure: reporter.sendWorkshopClientFailure,
  workshopClientFailureDetails: () => ({ operation: 'render_root' }),
}));

afterEach(() => {
  document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  window.localStorage.clear();
  vi.unstubAllEnvs();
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
    expect(page.getByRole('heading', {
      name: translate(messages, 'zh', 'workshopglobalerror.workshopIsTemporarilyUnavailable'),
    })).toBeInTheDocument();
    fireEvent.click(page.getByRole('button', { name: translate(messages, 'zh', 'workshopembedaccessgate.tryAgain') }));
    expect(reset).toHaveBeenCalledOnce();
    fireEvent.click(page.getByText('诊断信息'));
    expect(page.getByRole('button', { name: diagnosticsMessages.zh.copyDiagnostics })).toBeEnabled();
    expect(page.queryByRole('switch')).not.toBeInTheDocument();
  } finally {
    await act(() => root.unmount());
  }
});

it('sends the root failure from its diagnostics when the user turns on reporting there', async () => {
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@sentry.example/42');
  const error = new Error('private root failure');
  const root = createRoot(document);
  try {
    await act(async () => {
      root.render(<WorkshopGlobalError error={error} reset={vi.fn()} />);
    });

    const page = within(document.body);
    fireEvent.click(page.getByText(diagnosticsMessages.en.diagnostics, { selector: 'summary' }));
    const toggle = await page.findByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(await page.findByText(/^sent\./iu)).toBeVisible();
    expect(reporter.sendWorkshopClientFailure).toHaveBeenCalledExactlyOnceWith(error, {
      subsystem: 'observability', operation: 'render_root',
    });
  } finally {
    await act(() => root.unmount());
  }
});
