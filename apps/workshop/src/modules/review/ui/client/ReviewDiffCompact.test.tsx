/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { ReviewDiffCompact, type ReviewDiffCompactProps } from './ReviewDiffCompact';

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

describe('ReviewDiffCompact', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('renders a tablist with per-section totals from the summary', () => {
    const markup = renderToStaticMarkup(<ReviewDiffCompact diff={baseDiff()} />);

    expect(markup).toContain('role="tablist"');
    expect(markup.match(/role="tab"/g)).toHaveLength(5);
    expect(markup).toContain('role="tabpanel"');
    for (const label of ['包字段', '依赖', '条目', '资源', '文本']) {
      expect(markup).toContain(label);
    }
    // 包字段共 2 项,选项卡计数取自 summary 而非可见子集。
    expect(markup).toContain('c-review-compact__count');
  });

  it('implements automatic APG tab activation with roving focus', () => {
    render(<ReviewDiffCompact diff={baseDiff()} />);

    const packageTab = screen.getByRole('tab', { name: /包字段/u });
    const relationsTab = screen.getByRole('tab', { name: /依赖/u });
    const textTab = screen.getByRole('tab', { name: /文本/u });
    expect(packageTab).toHaveAttribute('tabindex', '0');
    expect(relationsTab).toHaveAttribute('tabindex', '-1');

    packageTab.focus();
    fireEvent.keyDown(packageTab, { key: 'ArrowRight' });
    expect(relationsTab).toHaveFocus();
    expect(relationsTab).toHaveAttribute('aria-selected', 'true');
    expect(packageTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(/依赖/u);
    expect(screen.getByText('daoyuan.core')).toBeInTheDocument();

    fireEvent.keyDown(relationsTab, { key: 'End' });
    expect(textTab).toHaveFocus();
    expect(textTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(textTab, { key: 'ArrowRight' });
    expect(packageTab).toHaveFocus();
    expect(packageTab).toHaveAttribute('aria-selected', 'true');
  });

  it('activates the first non-empty section and renders dense value rows', () => {
    const markup = renderToStaticMarkup(<ReviewDiffCompact diff={baseDiff()} />);

    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('/displayName');
    expect(markup).toContain('>Old snow</code>');
    expect(markup).toContain('>Snow</code>');
    expect(markup).not.toContain('&quot;Old snow&quot;');
    expect(markup).not.toContain('&quot;Snow&quot;');
    expect(markup).toContain('c-review-compact__row--value');
    expect(markup).toContain('当前显示 1 / 2 项包字段变更');
    // 非激活分区不渲染内容。
    expect(markup).not.toContain('daoyuan.core');
    expect(markup).not.toContain('entry_01890d57');
  });

  it('falls back to the text tab and renders diffstat bars when earlier sections are empty', () => {
    const diff = baseDiff({
      packageChanges: [],
      relationChanges: [],
      entryChanges: [],
      assetChanges: [],
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 1,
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
    const markup = renderToStaticMarkup(<ReviewDiffCompact diff={diff} />);

    expect(markup).toContain('README.md');
    expect(markup).toContain('c-review-compact__diffstat-bar');
    expect(markup).toContain('+2');
    expect(markup).toContain('−1');
    expect(markup).toContain('4 → 5 行 · 40 → 52 B');
    expect(markup).toContain('查看文本差异说明');
  });

  it('explains the text diff scope on demand instead of in the flow', async () => {
    const diff = baseDiff({
      packageChanges: [],
      relationChanges: [],
      entryChanges: [],
      assetChanges: [],
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 1,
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

    expect(screen.queryByText(/Markdown\/CSS 正文不会进入 React tree/u))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看文本差异说明' }));
    expect(await screen.findByRole('dialog', { name: '文本差异说明' }))
      .toHaveTextContent(/Markdown\/CSS 正文不会进入 React tree/u);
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
    const markup = renderToStaticMarkup(<ReviewDiffCompact diff={diff} />);

    expect(markup).toContain('没有包字段变更。');
  });
});
