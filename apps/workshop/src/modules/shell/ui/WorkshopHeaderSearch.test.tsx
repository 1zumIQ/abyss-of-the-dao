/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { describe, expect, it, vi } from 'vitest';
import { WorkshopHeaderSearch } from './WorkshopHeaderSearch';

// Match the App Router entry selected by Next.js in the application build.
vi.mock('next/form', async () => ({
  default: (await import('next/dist/client/app-dir/form')).default,
}));

describe('WorkshopHeaderSearch', () => {
  it.each(['brief', 'detailed'] as const)('navigates from other routes without a document submission (%s)', (mode) => {
    const push = vi.fn();
    const router: AppRouterInstance = {
      bfcacheId: 'search-test',
      push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn(),
    };
    render(
      <AppRouterContext.Provider value={router}>
        <NuqsTestingAdapter>
          <WorkshopHeaderSearch directory={false} action="/workshop/configurations" />
        </NuqsTestingAdapter>
      </AppRouterContext.Provider>,
    );
    if (mode === 'detailed') fireEvent.click(screen.getByRole('button', { name: 'Search mode: Basic' }));
    const query = '山海 & foo+bar #1';
    fireEvent.change(screen.getByRole('searchbox', { name: "Search public content" }), { target: { value: query } });

    expect(fireEvent.submit(screen.getByRole('search'))).toBe(false);
    expect(push).toHaveBeenCalledOnce();
    const destination = new URL(push.mock.calls[0]![0] as string, window.location.href);
    expect(destination.pathname).toBe('/workshop');
    expect(Object.fromEntries(destination.searchParams)).toEqual({ query, searchMode: mode });
  });

  it('searches in the current scope and resets the page position', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter searchParams="?type=mod&tag=story&cursor=next" hasMemory onUrlUpdate={onUrlUpdate}>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: "Search public content" }), { target: { value: '  山海  ' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get('query')).toBe('山海'));
    const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams as URLSearchParams;
    expect(params.get('type')).toBe('mod');
    expect(params.get('tag')).toBe('story');
    expect(params.has('cursor')).toBe(false);
  });

  it('clears the query and tag filters together from the search field', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter searchParams="?query=shan+hai&tag=story" hasMemory onUrlUpdate={onUrlUpdate}>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    const clear = screen.getByRole('button', { name: "Clear filters" });
    fireEvent.click(clear);
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled());
    const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams as URLSearchParams;
    expect(params.has('query')).toBe(false);
    expect(params.has('tag')).toBe(false);
  });

  it('hides the filter clear button without active filters and on other routes', () => {
    render(
      <NuqsTestingAdapter hasMemory>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    expect(screen.queryByRole('button', { name: "Clear filters" })).not.toBeInTheDocument();

    render(
      <NuqsTestingAdapter searchParams="?query=shan+hai" hasMemory>
        <WorkshopHeaderSearch directory={false} />
      </NuqsTestingAdapter>,
    );
    expect(screen.queryByRole('button', { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it('keeps publisher search on the publisher route even before hydration', () => {
    const action = '/workshop/publishers/pub_v1_example';
    render(<NuqsTestingAdapter><WorkshopHeaderSearch directory action={action} /></NuqsTestingAdapter>);
    expect(screen.getByRole('search')).toHaveAttribute('action', action);
  });

  it('offers a directory search from other Workshop routes with brief default', () => {
    render(<NuqsTestingAdapter><WorkshopHeaderSearch directory={false} /></NuqsTestingAdapter>);
    expect(screen.getByRole('search')).toHaveAttribute('action', '/workshop');
    expect(screen.getByRole('searchbox', { name: "Search public content" })).toHaveAttribute('name', 'query');
    expect(screen.getByRole('button', { name: 'Search mode: Basic' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: "Search public content" })).toHaveAttribute('placeholder', "Search titles, descriptions, or authors");
  });

  it('defaults to brief search mode and toggles to detailed mode in directory', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter hasMemory onUrlUpdate={onUrlUpdate}>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    const modeSwitch = screen.getByRole('button', { name: 'Search mode: Basic' });
    expect(modeSwitch).toBeInTheDocument();
    const searchbox = screen.getByRole('searchbox', { name: "Search public content" });
    expect(searchbox).toHaveAttribute('placeholder', "Search titles, descriptions, or authors");

    fireEvent.click(modeSwitch);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Search mode: + entries' })).toBeInTheDocument();
    });
    expect(searchbox).toHaveAttribute('placeholder', "Search titles, descriptions, authors, and entries");
  });
});
