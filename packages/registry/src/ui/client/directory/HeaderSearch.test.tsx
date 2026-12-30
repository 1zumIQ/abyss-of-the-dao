/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { describe, expect, it, vi } from 'vitest';

import { uiMessages } from '@daoyuan/ui/messages';

import { HeaderSearch } from './HeaderSearch';
import { messages } from './search-messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const searchModeName = (mode: 'directorySearchModes.basic' | 'directorySearchModes.entries') =>
  translate(uiMessages, 'en', 'searchMode', { label: t(mode) });
const searchbox = () => screen.getByRole('searchbox', { name: t('searchform.searchPublicContent') });

// Match the App Router entry selected by Next.js in the application build.
vi.mock('next/form', async () => ({
  default: (await import('next/dist/client/app-dir/form')).default,
}));

function lastSearchParams(onUrlUpdate: ReturnType<typeof vi.fn>) {
  return onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams | undefined;
}

describe('HeaderSearch', () => {
  it.each(['brief', 'detailed'] as const)('navigates from other routes without a document submission (%s)', (mode) => {
    const push = vi.fn();
    const router: AppRouterInstance = {
      bfcacheId: 'search-test',
      push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
    };
    render(
      <AppRouterContext.Provider value={router}>
        <NuqsTestingAdapter>
          <HeaderSearch directory={false} action="/workshop/configurations" />
        </NuqsTestingAdapter>
      </AppRouterContext.Provider>,
    );
    if (mode === 'detailed') fireEvent.click(screen.getByRole('button', { name: searchModeName('directorySearchModes.basic') }));
    const query = '山海 & foo+bar #1';
    fireEvent.change(searchbox(), { target: { value: query } });

    expect(fireEvent.submit(screen.getByRole('search'))).toBe(false);
    expect(push).toHaveBeenCalledOnce();
    const destination = new URL(push.mock.calls[0]![0] as string, window.location.href);
    expect(destination.pathname).toBe('/workshop');
    expect(Object.fromEntries(destination.searchParams)).toEqual({ query, searchMode: mode });
  });

  it('submits to the directory address of the language being read', () => {
    render(
      <LocaleProvider initialLocale="zh" localizesLinks>
        <NuqsTestingAdapter><HeaderSearch directory={false} /></NuqsTestingAdapter>
      </LocaleProvider>,
    );
    expect(screen.getByRole('search').getAttribute('action')).toBe('/workshop/zh');
  });

  it('searches in the current scope and resets the page position', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter searchParams="?type=mod&tag=story&cursor=next" hasMemory onUrlUpdate={onUrlUpdate}>
        <HeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    fireEvent.change(searchbox(), { target: { value: '  山海  ' } });

    fireEvent.submit(screen.getByRole('search'));

    await waitFor(() => expect(lastSearchParams(onUrlUpdate)?.get('query')).toBe('山海'));
    expect(lastSearchParams(onUrlUpdate)?.get('type')).toBe('mod');
    expect(lastSearchParams(onUrlUpdate)?.get('tag')).toBe('story');
    expect(lastSearchParams(onUrlUpdate)?.has('cursor')).toBe(false);
  });

  it('clears only the query from the search field; the theme keeps its chip', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter searchParams="?query=shan+hai&tag=story" hasMemory onUrlUpdate={onUrlUpdate}>
        <HeaderSearch directory />
      </NuqsTestingAdapter>,
    );

    fireEvent.click(screen.getByRole('button', { name: t('searchform.clearFilters') }));

    await waitFor(() => expect(lastSearchParams(onUrlUpdate)).toBeDefined());
    expect(lastSearchParams(onUrlUpdate)?.has('query')).toBe(false);
    expect(lastSearchParams(onUrlUpdate)?.get('tag')).toBe('story');
  });

  it.each([
    ['without a query', '?tag=story', true],
    ['on other routes', '?query=shan+hai', false],
  ])('hides the clear button %s', (_, searchParams, directory) => {
    render(
      <NuqsTestingAdapter searchParams={searchParams} hasMemory>
        <HeaderSearch directory={directory} />
      </NuqsTestingAdapter>,
    );

    expect(screen.queryByRole('button', { name: t('searchform.clearFilters') })).not.toBeInTheDocument();
  });

  it('keeps publisher search on the publisher route even before hydration', () => {
    const action = '/workshop/publishers/pub_v1_example';
    render(<NuqsTestingAdapter><HeaderSearch directory action={action} /></NuqsTestingAdapter>);

    expect(screen.getByRole('search')).toHaveAttribute('action', action);
  });

  it('offers a directory search from other Workshop routes with brief default', () => {
    render(<NuqsTestingAdapter><HeaderSearch directory={false} /></NuqsTestingAdapter>);

    // The form's action and field name are the document-submission contract before hydration.
    expect(screen.getByRole('search')).toHaveAttribute('action', '/workshop');
    expect(searchbox()).toHaveAttribute('name', 'query');
    expect(screen.getByRole('button', { name: searchModeName('directorySearchModes.basic') })).toBeInTheDocument();
  });

  it('toggles the directory search to the detailed mode and writes it to the URL', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter hasMemory onUrlUpdate={onUrlUpdate}>
        <HeaderSearch directory />
      </NuqsTestingAdapter>,
    );

    fireEvent.click(screen.getByRole('button', { name: searchModeName('directorySearchModes.basic') }));

    expect(await screen.findByRole('button', { name: searchModeName('directorySearchModes.entries') })).toBeInTheDocument();
    expect(lastSearchParams(onUrlUpdate)?.get('searchMode')).toBe('detailed');
  });
});
