/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { registryMessages } from '@daoyuan/registry/messages';

import { DirectoryEntrySearchStatus } from './DirectoryEntrySearchStatus';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);

const searching = { loading: true, retrying: false, checked: 2, total: 9, failed: 0, failure: null, canRetry: true, retry: () => undefined };

describe('DirectoryEntrySearchStatus', () => {
  it('shows progress without a retry while searching', () => {
    render(<DirectoryEntrySearchStatus search={searching} />);

    expect(screen.getByRole('status')).toHaveTextContent(t('searching_entries'));
    // A native <progress>; its value attribute is what assistive technology reads.
    expect(screen.getByRole('progressbar', { name: t('entry_search_progress') })).toHaveAttribute('value', '2');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('reports failures after the search and retries them on request', () => {
    const retry = vi.fn();
    const failure = { operation: 'read_release_content', packageId: 'dlc:daoyuan.item1', reason: 'http-status' };
    render(<DirectoryEntrySearchStatus search={{ ...searching, loading: false, checked: 9, failed: 1, failure, retry }} />);
    expect(screen.getAllByRole('status')[0]).toHaveTextContent(t('some_entries_could_not_be_searched'));
    expect(screen.getByText(/Package: dlc:daoyuan\.item1/u)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('retry_failed_items') }));

    expect(retry).toHaveBeenCalledOnce();
  });

  it('reports an interrupted search without a retry it cannot run', () => {
    render(<DirectoryEntrySearchStatus search={{ ...searching, loading: false, failed: 7, canRetry: false }} />);

    expect(screen.getByRole('status')).toHaveTextContent(t('some_entries_could_not_be_searched'));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows a retrying status without progress or a retry action while retrying', () => {
    render(<DirectoryEntrySearchStatus search={{ ...searching, retrying: true, checked: 9, failed: 1 }} />);

    expect(screen.getByRole('status')).toHaveTextContent(t('retrying_entries'));
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('disappears once the search completes without failures', () => {
    render(<DirectoryEntrySearchStatus search={{ ...searching, loading: false, checked: 9 }} />);

    expect(screen.queryByRole('region', { name: t('entry_search_status') })).not.toBeInTheDocument();
  });
});
