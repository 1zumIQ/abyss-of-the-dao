import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ReadmePreview } from './ReadmePreview';

describe('ReadmePreview', () => {
  it('uses the public page-safe heading and GFM presentation contract', () => {
    const markup = renderToStaticMarkup(
      <ReadmePreview
        assets={[]}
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
      <ReadmePreview
        assets={[]}
        value={'1. 第一步\n2. 第二步\n\n- 父项\n  - 嵌套项\n\n- [ ] 待办'}
      />,
    );

    expect(markup).toMatch(/<ol>.*第一步.*第二步.*<\/ol>/su);
    expect(markup).toMatch(/<ul(?: [^>]*)?>.*父项.*<ul>.*嵌套项.*<\/ul>.*<\/ul>/su);
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain('disabled');
  });
});
