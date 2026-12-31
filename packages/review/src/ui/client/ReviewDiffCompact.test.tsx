/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import type { ReviewDiffChangeTransport } from '@daoyuan/review/domain';
import { reviewDisplayMessages } from '@daoyuan/review/testing/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { ReviewDiffCompact, type ReviewDiffCompactProps } from './ReviewDiffCompact';

type Diff = ReviewDiffCompactProps['diff'];

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);
const td = (key: keyof typeof reviewDisplayMessages.en) => translate(reviewDisplayMessages, 'en', key);
const nextPage = translate(workshopShellMessages, 'en', 'pagerlabels.nextPage');
const tabName = (key: keyof typeof messages.en) => new RegExp(t(key), 'u');

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-1234567${String(index).padStart(5, '0')}`;
const currentPackage = {
  type: 'mod' as const,
  id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  name: `pub_v1_${'a'.repeat(32)}.snow`,
  version: '1.0.0',
  displayName: 'Snow',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
};

function visibility(totalCount: number, visibleCount: number) {
  return { totalCount, visibleCount, truncated: visibleCount < totalCount };
}

function baseDiff(overrides?: Partial<Diff>): Diff {
  return {
    isInitialRelease: true,
    baselinePackage: null,
    currentPackage,
    packageChanges: [{
      kind: 'changed',
      pointer: '/displayName',
      before: 'Old snow',
      after: 'Snow',
    }],
    relationChanges: [{
      kind: 'added',
      relation: 'dependency',
      targetId: 'daoyuan.core',
      beforeRange: null,
      afterRange: '^5.2.0',
    }],
    entryChanges: [{
      kind: 'changed',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac3',
      beforeType: 'worldbook',
      afterType: 'worldbook',
      beforeIndex: 0,
      afterIndex: 1,
      moved: true,
      fieldChangeCount: 3,
      fieldChanges: [{ kind: 'changed', pointer: '/content/name' }],
      fieldChangesTruncated: true,
    }],
    assetChanges: [{
      kind: 'changed',
      assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ac4',
      before: { assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ac4', label: 'Old snow', path: 'assets/old.webp' },
      after: { assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ac4', label: 'Snow', path: 'assets/snow.webp' },
      pathChange: { before: 'assets/old.webp', after: 'assets/snow.webp' },
      contentChanged: true,
      metadataChangeCount: 1,
      metadataChanges: [{ kind: 'changed', pointer: '/label', before: 'Old snow', after: 'Snow' }],
      metadataChangesTruncated: false,
    }],
    readmeChange: {
      path: 'README.md',
      kind: 'changed',
      beforeIndex: 0,
      afterIndex: 0,
      moved: false,
      contentChanged: true,
      beforeLineCount: 4,
      afterLineCount: 5,
      addedLineCount: 2,
      removedLineCount: 1,
      beforeByteLength: 40,
      afterByteLength: 52,
    },
    styleChanges: [],
    replacements: [],
    entryLabels: { 'entry_01890d57-02d8-7cc1-98a1-123456789ac3': 'Snowfield' },
    conversions: [],
    summary: {
      packageFieldChanges: 2,
      relationChanges: 1,
      entryChanges: 1,
      assetChanges: 1,
      textFileChanges: 1,
    },
    sections: {
      packageChanges: visibility(2, 1),
      relationChanges: visibility(1, 1),
      entryChanges: visibility(1, 1),
      entryFieldChanges: visibility(3, 1),
      valueChanges: visibility(2, 2),
      assetChanges: visibility(1, 1),
      styleChanges: visibility(0, 0),
    },
    ...overrides,
  };
}

/** The diff of a package that changed only its entries. */
function entryDiff(entryChanges: Diff['entryChanges'], overrides?: Partial<Diff>): Diff {
  const count = visibility(entryChanges.length, entryChanges.length);
  return baseDiff({
    packageChanges: [], relationChanges: [], assetChanges: [], readmeChange: null, entryChanges,
    summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: entryChanges.length, assetChanges: 0, textFileChanges: 0 },
    sections: { ...baseDiff().sections, packageChanges: visibility(0, 0), relationChanges: visibility(0, 0), entryChanges: count, assetChanges: visibility(0, 0) },
    ...overrides,
  });
}

const added = (index: number): Diff['entryChanges'][number] => ({ kind: 'added', entryId: id(index), afterType: 'worldbook', afterIndex: index });
const converted = (index: number): Diff['entryChanges'][number] => ({
  kind: 'changed', entryId: id(index), beforeType: 'worldbook', afterType: 'character', beforeIndex: index, afterIndex: index,
  moved: index === 9, fieldChangeCount: 3, fieldChanges: [], fieldChangesTruncated: true,
});

/** What the change read answers, by its query. */
let changes: Record<string, ReviewDiffChangeTransport>;

/** The open change's read has failed and offers another, as an unanswered read does here. */
const unreadChange = () => screen.findByRole('button', { name: td('reviewshowcaseerrornote.reload') });

async function openTab(key: keyof typeof messages.en) {
  await unreadChange();
  fireEvent.click(screen.getByRole('tab', { name: tabName(key) }));
}

function renderDiff(diff: Diff) {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <ReviewDiffCompact diff={diff} submissionId={submissionId} />
    </SWRConfig>,
  );
}

beforeEach(() => {
  changes = {};
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input), window.location.origin);
    const change = changes[url.searchParams.toString()];
    return change
      ? new Response(JSON.stringify({ schemaVersion: 1, data: change }), { headers: { 'Content-Type': 'application/json' } })
      : new Response(null, { status: 503 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  // Each test renders a fresh diff; the open tab is recorded per history entry.
  window.history.replaceState(null, '', window.location.href);
});

describe('ReviewDiffCompact', () => {
  it('implements automatic APG tab activation with roving focus', async () => {
    renderDiff(baseDiff());

    const entriesTab = screen.getByRole('tab', { name: tabName('reviewsubmissionmodal.entry') });
    const relationsTab = screen.getByRole('tab', { name: tabName('arealabels.dependenciesAndConflicts') });
    expect(entriesTab).toHaveAttribute('tabindex', '0');
    expect(relationsTab).toHaveAttribute('tabindex', '-1');

    await unreadChange();
    entriesTab.focus();
    fireEvent.keyDown(entriesTab, { key: 'ArrowLeft' });
    expect(relationsTab).toHaveFocus();
    expect(relationsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(tabName('arealabels.dependenciesAndConflicts'));

    fireEvent.keyDown(relationsTab, { key: 'End' });
    expect(screen.getByRole('tab', { name: tabName('diffTabs.text') })).toHaveFocus();
    await unreadChange();
  });

  it('lists every package field with its value and leaves the version out of the count', async () => {
    changes['section=package'] = { kind: 'package', changes: [
      { kind: 'changed', pointer: '/displayName', before: 'Old snow', after: 'Snow' },
      { kind: 'changed', pointer: '/tags', before: ['story'], after: ['story', 'visual'] },
      { kind: 'changed', pointer: '/version', before: '0.9.0', after: '1.0.0' },
    ] };
    renderDiff(baseDiff({ summary: { ...baseDiff().summary, packageFieldChanges: 3 } }));
    await openTab('diffTabs.workInformation');

    expect(await screen.findByText('/displayName')).toBeInTheDocument();
    expect(screen.getByText(/Old snow → Snow/u)).toBeInTheDocument();
    expect(screen.getByText('/tags')).toBeInTheDocument();
    expect(screen.queryByText('/version')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: tabName('diffTabs.workInformation') })).toHaveTextContent('2');
  });

  it('shows the lines a text file changed', async () => {
    changes['path=README.md'] = { kind: 'text', path: 'README.md', before: '# Snow\nOld line', after: '# Snow\nNew line' };
    renderDiff(baseDiff());
    await openTab('diffTabs.text');

    expect(await screen.findByText('+1')).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/# Snow.*Old line.*New line/u);
  });

  it('shows the empty state when a release has no changes at all', async () => {
    changes['section=package'] = { kind: 'package', changes: [] };
    renderDiff(entryDiff([], { currentPackage: { ...currentPackage, version: '1.0.0' }, baselinePackage: currentPackage, isInitialRelease: false }));
    expect(await screen.findByText(t('reviewdiffcompact.noSpecificFieldChanges'))).toBeInTheDocument();
  });
});

describe('changed entries', () => {
  const detail = () => within(screen.getByRole('heading', { level: 3 }).parentElement!.parentElement!);

  it('opens an entry with its name, full ID and every changed value', async () => {
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac4';
    changes[`entryId=${id(2)}`] = { kind: 'entry', contentVersion: 5, imageLabels: { [assetId]: 'Portrait' }, change: {
      kind: 'changed', entryId: id(2), beforeType: 'character', afterType: 'character', beforeIndex: 2, afterIndex: 2, moved: false,
      fields: [
        { kind: 'changed', pointer: '/content/images', before: [], after: [{ assetId, theme: 'Snow', tags: [] }] },
        { kind: 'added', pointer: '/content/injection', after: { automaticEncounters: false } },
        { kind: 'changed', pointer: '/content/worldbook/content', before: 'Old line', after: 'New line' },
      ],
    } } as never;
    renderDiff(entryDiff([added(1), { ...converted(2), beforeType: 'character' } as never], { entryLabels: { [id(1)]: 'First', [id(2)]: 'Second' } }));

    fireEvent.click(screen.getByRole('button', { name: /Second/u }));

    expect(await screen.findByText('/images')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Second');
    expect(detail().getByText(id(2))).toBeInTheDocument();
    expect(detail().getByText(/None → Portrait/u)).toBeInTheDocument();
    expect(detail().getByText('/injection/automaticEncounters')).toBeInTheDocument();
    expect(detail().getByText('+1')).toBeInTheDocument();
  });

  it('states where a moved entry was and is, in the list and beside it', async () => {
    renderDiff(entryDiff([{
      kind: 'changed', entryId: id(1), beforeType: 'worldbook', afterType: 'worldbook', beforeIndex: 59, afterIndex: 0,
      moved: true, fieldChangeCount: 0, fieldChanges: [], fieldChangesTruncated: false,
    }], { entryLabels: { [id(1)]: 'First' } }));
    const position = t('entrymeta.position', { value1: '59', value2: '0' });
    expect(screen.getByRole('button', { name: new RegExp(`First.*${position}`, 'u') })).toBeInTheDocument();
    expect(detail().getByText(new RegExp(position, 'u'))).toBeInTheDocument();
    await unreadChange();
  });

  it('folds entries converted alike into one row that opens to each of them', async () => {
    const entryIds = Array.from({ length: 10 }, (_, index) => id(index));
    renderDiff(entryDiff([...entryIds.map((_, index) => converted(index)), added(20)], {
      entryLabels: Object.fromEntries([...entryIds, id(20)].map((entryId, index) => [entryId, `Person ${index}`])),
      conversions: [{
        beforeType: 'worldbook', afterType: 'character', entryIds,
        fields: [
          { kind: 'varies', pointer: '/content/worldbook/content' },
          { kind: 'changed', pointer: '/type', before: 'worldbook', after: 'character' },
        ],
      }],
    }));

    const conversion = `${entryKindLabel('worldbook', 'en')} → ${entryKindLabel('character', 'en')}`;
    const group = screen.getByRole('button', { name: new RegExp(conversion, 'u') });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(detail().getByText(t('conversion.varies'))).toBeInTheDocument();
    expect(detail().getByText('/type')).toBeInTheDocument();

    const members = within(screen.getByRole('list', { name: conversion }));
    expect(members.getAllByRole('button')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: nextPage }));
    // A conversion can move too; its row says so.
    expect(members.getByRole('button', { name: new RegExp(`Person 9.*${t('textchangerow.orderChanged')}`, 'u') })).toBeInTheDocument();

    fireEvent.click(group);
    expect(group).toHaveAttribute('aria-expanded', 'false');
  });

  it('lists the named fields of an added entry and keeps its other fields at hand', async () => {
    const content = { displayName: 'First', images: [], worldbook: { keys: ['snow'], secondary_keys: [], content: 'Snow falls.', extensions: { sticky: null } } };
    changes[`entryId=${id(1)}`] = {
      kind: 'entry', contentVersion: 5, imageLabels: {},
      change: { kind: 'added', entryId: id(1), afterIndex: 1, after: { entryId: id(1), type: 'worldbook', content } },
    } as never;
    renderDiff(entryDiff([added(1)], { entryLabels: { [id(1)]: 'First' } }));

    expect(await screen.findByText('/worldbook/keys')).toBeInTheDocument();
    expect(screen.queryByText('/worldbook/secondary_keys')).not.toBeInTheDocument();
    expect(screen.queryByText('/worldbook/extensions/sticky')).not.toBeInTheDocument();
    expect(screen.getByText(t('entrydetail.allFields'))).toBeInTheDocument();
  });

  it('marks an in-place replacement with its target', async () => {
    renderDiff(entryDiff([added(1)], {
      entryLabels: { [id(1)]: 'daoyuan.regex.snow_filter' },
      replacements: [{ entryId: id(1), before: null, after: { target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow_filter' } } }],
    }));
    expect(detail().getByText(t('entrychangerow.inPlaceReplacement'))).toBeInTheDocument();
    expect(detail().getByText('daoyuan.core · daoyuan.regex.snow_filter')).toBeInTheDocument();
    await unreadChange();
  });

  it('reads an entry again after its change could not be loaded', async () => {
    renderDiff(entryDiff([added(1)], { entryLabels: { [id(1)]: 'First' } }));
    const retry = await unreadChange();
    changes[`entryId=${id(1)}`] = {
      kind: 'entry', contentVersion: 5, imageLabels: {},
      change: { kind: 'added', entryId: id(1), afterIndex: 1, after: { entryId: id(1), type: 'worldbook', content: { displayName: 'First' } } },
    } as never;
    fireEvent.click(retry);
    expect(await screen.findByText('/displayName')).toBeInTheDocument();
  });
});
