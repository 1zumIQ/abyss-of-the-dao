/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { describe, expect, it, vi } from 'vitest';
import { WorkshopHeaderSearch } from './WorkshopHeaderSearch';

describe('WorkshopHeaderSearch', () => {
  it('searches in the current scope and resets the page position', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter searchParams="?type=mod&tag=story&cursor=next" hasMemory onUrlUpdate={onUrlUpdate}>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索公开内容' }), { target: { value: '  山海  ' } });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(onUrlUpdate.mock.calls.at(-1)?.[0].searchParams.get('query')).toBe('山海'));
    const params = onUrlUpdate.mock.calls.at(-1)![0].searchParams as URLSearchParams;
    expect(params.get('type')).toBe('mod');
    expect(params.get('tag')).toBe('story');
    expect(params.has('cursor')).toBe(false);
  });

  it('keeps publisher search on the publisher route even before hydration', () => {
    const action = '/workshop/publishers/pub_v1_example';
    render(<NuqsTestingAdapter><WorkshopHeaderSearch directory action={action} /></NuqsTestingAdapter>);
    expect(screen.getByRole('search')).toHaveAttribute('action', action);
  });

  it('offers a directory search from other Workshop routes with brief default', () => {
    render(<NuqsTestingAdapter><WorkshopHeaderSearch directory={false} /></NuqsTestingAdapter>);
    expect(screen.getByRole('search')).toHaveAttribute('action', '/workshop');
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveAttribute('name', 'query');
    expect(screen.getByRole('button', { name: '搜索模式：简要' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: '搜索公开内容' })).toHaveAttribute('placeholder', '搜索标题、简介或作者');
  });

  it('defaults to brief search mode and toggles to detailed mode in directory', async () => {
    const onUrlUpdate = vi.fn();
    render(
      <NuqsTestingAdapter hasMemory onUrlUpdate={onUrlUpdate}>
        <WorkshopHeaderSearch directory />
      </NuqsTestingAdapter>,
    );
    const modeSwitch = screen.getByRole('button', { name: '搜索模式：简要' });
    expect(modeSwitch).toBeInTheDocument();
    const searchbox = screen.getByRole('searchbox', { name: '搜索公开内容' });
    expect(searchbox).toHaveAttribute('placeholder', '搜索标题、简介或作者');

    fireEvent.click(modeSwitch);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '搜索模式：＋条目' })).toBeInTheDocument();
    });
    expect(searchbox).toHaveAttribute('placeholder', '搜索标题、简介、作者及条目');
  });
});
