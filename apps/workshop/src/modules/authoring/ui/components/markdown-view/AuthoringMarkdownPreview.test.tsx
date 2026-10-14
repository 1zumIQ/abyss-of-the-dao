import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';

import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';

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

  it('uses the public page-safe heading and GFM presentation contract', () => {
    const markup = renderToStaticMarkup(
      <AuthoringMarkdownPreview
        assets={[]}
        className="preview"
        emptyClassName="empty"
        emptyMessage="尚为空"
        label="Markdown 预览"
        value={'# 一级标题\n\n## 二级标题\n\n###### 六级标题\n\n~~旧说明~~\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |'}
      />,
    );

    expect(markup).toContain('<h2>一级标题</h2>');
    expect(markup).toContain('<h3>二级标题</h3>');
    expect(markup).toContain('<h6>六级标题</h6>');
    expect(markup).not.toContain('<h1>');
    expect(markup).toContain('<del>旧说明</del>');
    expect(markup).toContain('<table>');
  });

  it('previews ordered, nested, and task lists with native semantics', () => {
    const markup = renderToStaticMarkup(
      <AuthoringMarkdownPreview
        assets={[]}
        className="preview"
        emptyClassName="empty"
        emptyMessage="尚为空"
        label="Markdown 预览"
        value={'1. 第一步\n2. 第二步\n\n- 父项\n  - 嵌套项\n\n- [ ] 待办'}
      />,
    );

    expect(markup).toMatch(/<ol>.*第一步.*第二步.*<\/ol>/su);
    expect(markup).toMatch(/<ul(?: [^>]*)?>.*父项.*<ul>.*嵌套项.*<\/ul>.*<\/ul>/su);
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain('disabled');
  });

  it('resolves only controlled package-relative links and images to Draft previews', () => {
    const markup = renderToStaticMarkup(
      <AuthoringMarkdownPreview
        assets={[asset]}
        className="preview"
        emptyClassName="empty"
        emptyMessage="尚为空"
        label="Markdown 预览"
        value={'[下载](./assets/snow.webp)\n\n![雪景](assets/snow.webp)\n\n![越界](../snow.webp)'}
      />,
    );

    const previewPath = '/workshop/api/drafts/01890d57-02d8-7cc1-98a1-123456789ab2/assets/asset_01890d57-02d8-7cc1-98a1-123456789ab1/preview/sha256%3Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    expect(markup.match(new RegExp(previewPath, 'gu'))).toHaveLength(2);
    expect(markup).toContain(`href="${previewPath}"`);
    expect(markup).toContain('alt="雪景"');
    expect(markup).toContain("Unauthorized image: 越界");
    expect(markup).not.toContain('src="../snow.webp"');
  });
});
