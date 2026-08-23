import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ReviewDiff, type ReviewDiffProps } from './ReviewDiff';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a data-next-link="" {...props}>{children}</a>
  ),
}));

const currentPackage = {
  type: 'mod' as const,
  id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  name: `pub_v1_${'a'.repeat(32)}.snow`,
  version: '1.0.0',
  displayName: 'Snow',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
};
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';

describe('ReviewDiff metadata visibility', () => {
  it('shows every visible/total boundary without rendering private diff bodies', () => {
    const privateAsset = {
      assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ac4',
      label: 'Snow',
      path: 'assets/snow.webp',
      blobId: 'BLOB_SENTINEL',
      sha256: 'HASH_SENTINEL',
      content: 'BODY_SENTINEL_ASSET',
    };
    const privateEntryChange = {
      kind: 'changed' as const,
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac3',
      beforeType: 'worldbook' as const,
      afterType: 'worldbook' as const,
      beforeIndex: 0,
      afterIndex: 1,
      moved: true,
      fieldChangeCount: 3,
      fieldChanges: [{
        kind: 'changed' as const,
        pointer: '/content/name',
        before: 'Old name',
        after: 'New name',
      }],
      fieldChangesTruncated: true,
      fields: [{ before: 'BODY_SENTINEL_ENTRY', after: 'BODY_SENTINEL_ENTRY' }],
    };
    const removedEntryId =
      'entry_01890d57-02d8-7cc1-98a1-123456789ac5';
    const privateAssetChange = {
      kind: 'changed' as const,
      assetId: privateAsset.assetId,
      before: privateAsset,
      after: privateAsset,
      pathChange: null,
      contentChanged: true,
      metadataChangeCount: 3,
      metadataChanges: [{
        kind: 'changed' as const,
        pointer: '/label',
        before: 'Old snow',
        after: 'Snow',
      }],
      metadataChangesTruncated: true,
      contentChange: { before: 'HASH_SENTINEL', after: 'HASH_SENTINEL' },
    };
    const privateReadmeChange = {
      path: 'README.md',
      kind: 'changed' as const,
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
      parts: [{ value: 'BODY_SENTINEL_README' }],
    };
    const diff: ReviewDiffProps['diff'] = {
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
      entryChanges: [privateEntryChange, {
        kind: 'removed',
        entryId: removedEntryId,
        beforeType: 'regex',
        beforeIndex: 2,
      }],
      assetChanges: [privateAssetChange],
      readmeChange: privateReadmeChange,
      styleChanges: [{
        path: 'assets/theme.css',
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
      }],
      summary: {
        packageFieldChanges: 2,
        relationChanges: 3,
        entryChanges: 3,
        assetChanges: 2,
        textFileChanges: 3,
      },
      sections: {
        packageChanges: { totalCount: 2, visibleCount: 1, truncated: true },
        relationChanges: { totalCount: 3, visibleCount: 1, truncated: true },
        entryChanges: { totalCount: 3, visibleCount: 2, truncated: true },
        entryFieldChanges: { totalCount: 3, visibleCount: 1, truncated: true },
        valueChanges: { totalCount: 5, visibleCount: 2, truncated: true },
        assetChanges: { totalCount: 2, visibleCount: 1, truncated: true },
        styleChanges: { totalCount: 2, visibleCount: 1, truncated: true },
      },
    };
    const markup = renderToStaticMarkup(
      <ReviewDiff diff={diff} submissionId={submissionId} />,
    );

    expect(markup).toContain('当前显示 1 / 2 项具体字段变更');
    expect(markup).toContain('当前显示 1 / 3 项依赖关系变更');
    expect(markup).toContain('当前显示 2 / 3 项条目变更');
    expect(markup).toContain('具体字段当前显示 1 / 3 项');
    expect(markup).toContain('当前显示 1 / 2 项图片与文件信息变更');
    expect(markup).toContain('图片与文件的具体字段当前显示 1 / 3 项');
    expect(markup).toContain('作品信息与图片、文件的具体字段当前显示 2 / 5 项');
    expect(markup).toContain('当前显示 2 / 3 项文本文件变更');
    expect(markup).toContain('完整内容请进入对应单项分区核对');
    expect(markup).toContain('Old snow');
    expect(markup).toContain('Snow');
    expect(markup).toContain('Old name');
    expect(markup).toContain('New name');
    expect(markup).toContain('∅ → ^5.2.0');
    expect(markup).toContain('review-diff-package-2f646973706c61794e616d65');
    expect(markup).toContain(
      'href="#review-diff-relation-dependency-daoyuan.core"',
    );
    expect(markup).toContain(
      `/workshop/review/submissions/${submissionId}?section=entry`,
    );
    expect(markup).toContain(`href="#review-diff-entry-${privateEntryChange.entryId}"`);
    expect(markup).toContain(`id="review-diff-entry-${removedEntryId}"`);
    expect(markup).toContain(`href="#review-diff-entry-${removedEntryId}"`);
    expect(markup).toContain(`href="#review-diff-asset-${privateAsset.assetId}"`);
    expect(markup).toContain('href="#review-diff-file-README.md"');
    expect(markup).toContain('href="#review-diff-file-assets/theme.css"');
    expect(markup.match(/data-next-link=""/gu)).toHaveLength(3);
    const removedEntryMarkup = markup.slice(
      markup.indexOf(`id="review-diff-entry-${removedEntryId}"`),
      markup.indexOf(
        '</article>',
        markup.indexOf(`id="review-diff-entry-${removedEntryId}"`),
      ),
    );
    expect(removedEntryMarkup).toContain('移除');
    expect(removedEntryMarkup).not.toContain('打开本次提交内容');
    expect(markup).toContain('查看README 与样式差异说明');
    for (const privateSentinel of [
      'BODY_SENTINEL_ASSET',
      'BODY_SENTINEL_ENTRY',
      'BODY_SENTINEL_README',
      'BLOB_SENTINEL',
      'HASH_SENTINEL',
    ]) {
      expect(markup).not.toContain(privateSentinel);
    }
  });
});
