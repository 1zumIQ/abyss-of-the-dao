/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { messages } from '../../messages';
import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';

/** Server-renders the preview and reads it back as a document fragment. */
function serverRender(element: ReactElement) {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(element);
  return within(container);
}

describe('AuthoringMarkdownPreview', () => {
  const asset: WorkshopAuthoringAssetDescriptorV1 = {
    assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ab1',
    label: 'Snow',
    path: 'assets/snow.webp',
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 1_024,
    height: 1_536,
    byteLength: 4_096,
    previewTarget: {
      kind: 'draft_asset',
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab2',
      assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ab1',
      contentVersion: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
  };
  const previewPath = '/workshop/api/drafts/01890d57-02d8-7cc1-98a1-123456789ab2/assets/asset_01890d57-02d8-7cc1-98a1-123456789ab1/preview/sha256%3Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

  function preview(value: string) {
    return serverRender(
      <AuthoringMarkdownPreview
        assets={[asset]}
        className="preview"
        emptyClassName="empty"
        emptyMessage="尚为空"
        label="Markdown 预览"
        value={value}
      />,
    );
  }

  it('keeps preview headings below the page heading', () => {
    const view = preview('# 一级标题\n\n## 二级标题\n\n###### 六级标题');

    expect(view.getByRole('heading', { name: '一级标题' })).toHaveProperty('tagName', 'H2');
    expect(view.getByRole('heading', { name: '二级标题' })).toHaveProperty('tagName', 'H3');
    expect(view.getByRole('heading', { name: '六级标题' })).toHaveProperty('tagName', 'H6');
    expect(view.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('resolves a package-relative link to the Draft asset preview', () => {
    expect(preview('[下载](./assets/snow.webp)').getByRole('link', { name: '下载' }))
      .toHaveAttribute('href', previewPath);
  });

  it('resolves a package-relative image to the Draft asset preview', () => {
    expect(preview('![雪景](assets/snow.webp)').getByRole('img', { name: '雪景' }))
      .toHaveAttribute('src', expect.stringContaining(previewPath));
  });

  it('blocks an image outside the package', () => {
    const view = preview('![越界](../snow.webp)');

    expect(view.getByRole('note'))
      .toHaveTextContent(translate(messages, 'en', 'markdownpreviewcontent.unauthorizedImage', { value1: '越界' }));
    expect(view.queryByRole('img')).not.toBeInTheDocument();
  });
});
