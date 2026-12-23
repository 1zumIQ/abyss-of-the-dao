/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { stubInertResizeObserver } from '@daoyuan/config/testing/resize-observer';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';
import { registryMessages } from '@daoyuan/registry/messages';

import { DirectoryRankingStatus } from './DirectoryRankingStatus';
import { DirectorySortControl } from './DirectorySortControl';
import { useDirectoryRanking } from './use-directory-ranking';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);
const clock = installEffectTestClock();

/** The control over a directory whose counts have failed, are being read, or are in. */
function Directory({ sort, counts, onSortChange = () => undefined }: Readonly<{
  sort: PublicDirectorySort;
  counts: 'failed' | 'reading' | 'complete';
  onSortChange?: (sort: PublicDirectorySort) => void;
}>) {
  const ranking = useDirectoryRanking({
    chosen: sort === 'downloads',
    pending: sort === 'downloads' && counts !== 'complete',
    failure: counts === 'failed' ? 'counts' : null,
    retrying: false,
    recoveries: { counts: () => undefined, collection: undefined, unlisted: undefined },
  });
  return <>
    <DirectorySortControl sort={sort} onSortChange={onSortChange} ranking={ranking} />
    <DirectoryRankingStatus ranking={ranking} />
  </>;
}

const downloads = () => screen.getByRole('radio', { name: t('sort_by_downloads') });
const renderDirectory = (props: Parameters<typeof Directory>[0]) => render(<Directory {...props} />, { wrapper: clock.Provider });

describe('DirectorySortControl', () => {
  beforeEach(() => {
    stubInertResizeObserver();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('gives the reason by itself when the chosen ranking fails, then closes it', async () => {
    const view = renderDirectory({ sort: 'downloads', counts: 'reading' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    view.rerender(<Directory sort="downloads" counts="failed" />);
    expect(screen.getByRole('tooltip')).toHaveTextContent(t('the_directory_keeps_its_default_order'));
    await clock.advance(5_000);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('gives the reason again on a tap, and closes it on Escape', async () => {
    const onSortChange = vi.fn();
    renderDirectory({ sort: 'downloads', counts: 'failed', onSortChange });
    await clock.advance(5_000);

    fireEvent.pointerDown(downloads(), { button: 0, pointerType: 'touch' });
    fireEvent.click(downloads());
    expect(downloads()).toHaveAccessibleDescription(expect.stringContaining(t('download_counts_did_not_load')));
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(onSortChange).not.toHaveBeenCalled();
  });

  it('gives the reason while keyboard focus is on the recovery action', async () => {
    renderDirectory({ sort: 'downloads', counts: 'failed' });
    await clock.advance(5_000);

    act(() => screen.getByRole('button', { name: t('retry_download_counts') }).focus());

    expect(screen.getByRole('tooltip')).toHaveTextContent(t('download_counts_did_not_load'));
  });

  it('returns focus to the sort option when the focused recovery action leaves', () => {
    const view = renderDirectory({ sort: 'downloads', counts: 'failed' });
    act(() => screen.getByRole('button', { name: t('retry_download_counts') }).focus());

    view.rerender(<Directory sort="downloads" counts="complete" />);

    expect(downloads()).toHaveFocus();
  });

  it('explains a failed ranking before it is chosen, and still lets it be chosen', async () => {
    const onSortChange = vi.fn();
    renderDirectory({ sort: 'latest', counts: 'failed', onSortChange });

    fireEvent.pointerMove(downloads(), { pointerType: 'mouse' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(t('choose_this_sort_to_retry'));
    fireEvent.click(downloads());

    expect(onSortChange).toHaveBeenCalledWith('downloads');
  });

  it('announces a recovery, then falls silent', async () => {
    const view = renderDirectory({ sort: 'downloads', counts: 'failed' });

    view.rerender(<Directory sort="downloads" counts="complete" />);
    expect(screen.getByText(t('sorted_by_downloads'))).toBeInTheDocument();
    await clock.advance(1_100);

    expect(screen.queryByText(t('sorted_by_downloads'))).not.toBeInTheDocument();
  });
});
