/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { reviewMessages } from '@daoyuan/review/testing/messages';
import { uiMessages } from '@daoyuan/ui/messages';

import { messages } from './messages';
import { ReviewDiffCompact, type ReviewDiffCompactProps } from './ReviewDiffCompact';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const tabName = (key: keyof typeof messages.en) => new RegExp(t(key), 'u');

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

function baseDiff(overrides?: Partial<ReviewDiffCompactProps['diff']>): ReviewDiffCompactProps['diff'] {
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


// Each test renders a fresh diff; the open tab is recorded per history entry.
afterEach(() => window.history.replaceState(null, '', window.location.href));

describe('ReviewDiffCompact', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('implements automatic APG tab activation with roving focus', () => {
    render(<ReviewDiffCompact diff={baseDiff()} />);

    const packageTab = screen.getByRole('tab', { name: tabName('diffTabs.workInformation') });
    const relationsTab = screen.getByRole('tab', { name: tabName('arealabels.dependenciesAndConflicts') });
    const textTab = screen.getByRole('tab', { name: tabName('diffTabs.text') });
    expect(packageTab).toHaveAttribute('tabindex', '0');
    expect(relationsTab).toHaveAttribute('tabindex', '-1');

    packageTab.focus();
    fireEvent.keyDown(packageTab, { key: 'ArrowRight' });
    expect(relationsTab).toHaveFocus();
    expect(relationsTab).toHaveAttribute('aria-selected', 'true');
    expect(packageTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(tabName('arealabels.dependenciesAndConflicts'));
    expect(screen.getByText('daoyuan.core')).toBeInTheDocument();

    fireEvent.keyDown(relationsTab, { key: 'End' });
    expect(textTab).toHaveFocus();
    expect(textTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(textTab, { key: 'ArrowRight' });
    expect(packageTab).toHaveFocus();
    expect(packageTab).toHaveAttribute('aria-selected', 'true');
  });

  it('activates the first non-empty section and preserves readable field values', () => {
    render(<ReviewDiffCompact diff={baseDiff()} />);
    const panel = within(screen.getByRole('tabpanel', { name: tabName('diffTabs.workInformation') }));
    expect(panel.getByText('/displayName')).toBeInTheDocument();
    expect(panel.getByText('Old snow')).toBeInTheDocument();
    expect(panel.getByText('Snow')).toBeInTheDocument();
    expect(panel.getByText(/1 \/ 2/)).toBeInTheDocument();
    expect(screen.queryByText('daoyuan.core')).not.toBeInTheDocument();
  });

  it('falls back to the text section and opens its diff explanation', async () => {
    render(<ReviewDiffCompact diff={baseDiff({
      packageChanges: [], relationChanges: [], entryChanges: [], assetChanges: [],
      summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 1 },
      sections: {
        packageChanges: visibility(0, 0), relationChanges: visibility(0, 0),
        entryChanges: visibility(0, 0), entryFieldChanges: visibility(0, 0),
        valueChanges: visibility(0, 0), assetChanges: visibility(0, 0), styleChanges: visibility(0, 0),
      },
    })} />);
    const text = within(screen.getByRole('tabpanel', { name: tabName('diffTabs.text') }));
    expect(text.getByText('README.md')).toBeInTheDocument();
    expect(text.getByText('+2')).toBeInTheDocument();
    expect(text.getByText('−1')).toBeInTheDocument();
    fireEvent.focus(text.getByRole('button', { name: translate(uiMessages, 'en', 'viewHelpFor', { label: t('reviewdiffcompact.textDiff') }) }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(translate(reviewMessages, 'en', 'textdiffscopehint.diffsCountChangesInLinesAndContentSizeOnly'));
  });

  it('marks an entry change that is an in-place replacement with its target', () => {
    const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac5';
    render(<ReviewDiffCompact diff={baseDiff({
      entryChanges: [
        ...baseDiff().entryChanges,
        { kind: 'added', entryId: replacementId, afterType: 'regex', afterIndex: 2 },
      ],
      replacements: [{
        entryId: replacementId,
        before: null,
        after: { target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow_filter' } },
      }],
    })} />);
    fireEvent.click(screen.getByRole('tab', { name: tabName('reviewsubmissionmodal.entry') }));
    const rows = within(screen.getByRole('tabpanel')).getAllByRole('listitem')
      .filter((row) => row.classList.contains('c-review-compact__row'));

    const replacementRow = rows.find((row) => row.textContent?.includes(replacementId))!;
    expect(within(replacementRow).getByText(t('entrychangerow.inPlaceReplacement'))).toBeInTheDocument();
    expect(within(replacementRow).getByText('daoyuan.core · daoyuan.regex.snow_filter')).toBeInTheDocument();
    // An addition stays unmarked.
    const additionRow = rows.find((row) => !row.textContent?.includes(replacementId))!;
    expect(within(additionRow).queryByText(t('entrychangerow.inPlaceReplacement'))).not.toBeInTheDocument();
  });

  it('shows the empty state when a release has no changes at all', () => {
    const diff = baseDiff({
      packageChanges: [],
      relationChanges: [],
      entryChanges: [],
      assetChanges: [],
      readmeChange: null,
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
      sections: {
        packageChanges: visibility(0, 0),
        relationChanges: visibility(0, 0),
        entryChanges: visibility(0, 0),
        entryFieldChanges: visibility(0, 0),
        valueChanges: visibility(0, 0),
        assetChanges: visibility(0, 0),
        styleChanges: visibility(0, 0),
      },
    });
    render(<ReviewDiffCompact diff={diff} />);
    expect(screen.getByText(t('reviewdiffcompact.noSpecificFieldChanges'))).toBeInTheDocument();
  });
});
