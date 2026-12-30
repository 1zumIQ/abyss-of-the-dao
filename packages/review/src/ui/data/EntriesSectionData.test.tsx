/** @vitest-environment jsdom */

import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import type { ReviewEntrySummaryTransport } from '@daoyuan/review/domain';

import {
  reviewDisplayMessages as displayMessages,
} from '@daoyuan/review/testing/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { EntriesSectionData } from './EntriesSectionData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);
const td = (key: keyof typeof displayMessages.en, parameters?: MessageParameters) => (
  translate(displayMessages, 'en', key, parameters)
);

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const sectionPath = `/workshop/api/review/submissions/${submissionId}/section`;
const entryIds = {
  a: 'entry_01890d57-02d8-7cc1-98a1-123456789a0a',
  b: 'entry_01890d57-02d8-7cc1-98a1-123456789a0b',
  c: 'entry_01890d57-02d8-7cc1-98a1-123456789a0c',
};

type AddedEntrySummary = Extract<ReviewEntrySummaryTransport, { operation: 'add' }>;

function entry(overrides: Partial<AddedEntrySummary>): AddedEntrySummary {
  return {
    entryId: entryIds.a,
    type: 'worldbook',
    operation: 'add',
    label: '条目甲',
    position: 0,
    enabled: true,
    excludeRecursion: null,
    preventRecursion: null,
    recursionWarning: false,
    ...overrides,
  };
}

const entries = [
  entry({ entryId: entryIds.a, type: 'worldbook', label: '条目甲' }),
  entry({ entryId: entryIds.b, type: 'character', label: '条目乙', position: 1, recursionWarning: true }),
  entry({ entryId: entryIds.c, type: 'regex', label: '条目丙', position: 2, enabled: false, excludeRecursion: true }),
];

type Reply = Readonly<{ status: number; body: unknown }>;
const page = (
  items: ReviewEntrySummaryTransport[],
  total = items.length,
  nextOffset: number | null = null,
  contentVersion = 2,
): Reply => ({
  status: 200,
  body: { schemaVersion: 3, data: { kind: 'entries', contentVersion, items, total, nextOffset } },
});

/** Section reads as the browser sends them, answered in order; the last reply repeats. */
function serveSections(...replies: Reply[]) {
  const fetchStub = vi.fn(async (_input: RequestInfo | URL) => {
    const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

function renderEntries(onSelectSection = vi.fn(), locale: Locale = 'en') {
  render(
    <LocaleProvider initialLocale={locale}>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <EntriesSectionData onSelectSection={onSelectSection} submissionId={submissionId} />
      </SWRConfig>
    </LocaleProvider>,
  );
  return onSelectSection;
}

/** An entry row's button reads its label, then its badges and ID. */
const entryButton = (label: string) => screen.findByRole('button', { name: (name) => name.startsWith(label) });

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EntriesSectionData', () => {
  it('names entry kinds in the language of the page', async () => {
    serveSections(page(entries));
    renderEntries(vi.fn(), 'zh');

    for (const kind of ['worldbook', 'character', 'regex'] as const) {
      expect(await screen.findByRole('region', { name: entryKindLabel(kind, 'zh') })).toBeInTheDocument();
    }
  });

  it.each([
    [entryKindLabel('worldbook', 'en'), '条目甲'],
    [entryKindLabel('character', 'en'), '条目乙'],
    [entryKindLabel('regex', 'en'), '条目丙'],
  ])('groups entries under their kind: %s', async (kind, label) => {
    serveSections(page(entries));
    renderEntries();

    const group = await screen.findByRole('region', { name: kind });

    expect(within(group).getByRole('button', { name: (name) => name.startsWith(label) })).toBeInTheDocument();
  });

  it.each([
    ['条目乙', t('entryrow.enableRecursiveActivation')],
    ['条目丙', t('entryrow.disable')],
    // A disabled entry that excludes recursion still shows its safety badge.
    ['条目丙', t('entryrow.recursionDisabled')],
  ])('badges %s with %s', async (label, badge) => {
    serveSections(page(entries));
    renderEntries();

    expect(within(await entryButton(label)).getByText(badge)).toBeInTheDocument();
  });

  it('lists an in-place replacement by its target in its kind group and opens it', async () => {
    const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0d';
    serveSections(page([
      entries[0]!,
      {
        entryId: replacementId,
        type: 'worldbook',
        operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' },
        position: 1,
      },
    ], 2, null, 4));
    const onSelectSection = renderEntries();

    const group = await screen.findByRole('region', { name: entryKindLabel('worldbook', 'en') });
    const row = within(group).getByRole('button', { name: (name) => name.startsWith('daoyuan.worldbook.snow_field') });
    expect(within(row).getByText(t('entryrow.inPlaceReplacement'))).toBeInTheDocument();
    expect(within(row).getByText('daoyuan.core')).toBeInTheDocument();
    // A replacement has no switch of its own, so it shows no switch badge.
    expect(within(row).queryByText(t('entryrow.disable'))).not.toBeInTheDocument();

    fireEvent.click(row);
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entry', entryId: replacementId });
  });

  it('selects the entry modal on click', async () => {
    serveSections(page(entries));
    const onSelectSection = renderEntries();

    fireEvent.click(await entryButton('条目乙'));

    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entry', entryId: entryIds.b });
  });

  it('reads the next page from the pager', async () => {
    const fetchStub = serveSections(page([entries[0]!], 120, 100), page([entries[1]!], 120, null));
    renderEntries();
    await entryButton('条目甲');

    fireEvent.click(screen.getByRole('button', { name: shell('pagerlabels.nextPage') }));

    expect(await entryButton('条目乙')).toBeInTheDocument();
    expect(fetchStub).toHaveBeenLastCalledWith(`${sectionPath}?section=entries&offset=100`, expect.anything());
  });

  it('degrades only this section when its read fails and reloads it on request', async () => {
    const fetchStub = serveSections(
      { status: 503, body: { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Private detail' } } },
      page(entries),
    );
    renderEntries();
    const alert = await screen.findByRole('alert');

    fireEvent.click(within(alert).getByRole('button', { name: td('reviewshowcaseerrornote.reload') }));

    expect(await entryButton('条目甲')).toBeInTheDocument();
    await waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
