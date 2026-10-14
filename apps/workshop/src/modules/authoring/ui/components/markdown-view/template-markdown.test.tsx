// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';
import { SafeMarkdown } from '@/modules/registry/ui/SafeMarkdown';

afterEach(cleanup);

const previews = {
  authoring: (source: string) => <AuthoringMarkdownPreview assets={[]} value={source} label="Preview" className="preview" emptyClassName="empty" emptyMessage="空" />,
  published: (source: string) => <SafeMarkdown source={source} allowedImageUrls={[]} />,
};

describe.each(Object.entries(previews))('%s template Markdown preview', (_name, preview) => {
  it('separates template controls while preserving headings and each branch as Markdown', () => {
    render(preview("@@if getvar('任务')\n@@private\n<% const step = getvar('目标'); %>\n# 妞妞寻友\n\n<% if (step === '收集线索') { %>\n- **收集线索**\n<% } else { %>\n> 继续调查\n<% } %>"));
    expect(screen.getByRole('heading', { name: '妞妞寻友' })).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('收集线索');
    expect(screen.getByText('继续调查')).toBeInTheDocument();
    expect(screen.getAllByText("EJS template code")).toHaveLength(4);
    expect(screen.getAllByText("Tavern template directives")).toHaveLength(2);
  });

  it('keeps pipes and Markdown punctuation inside inline expressions out of table layout', () => {
    const expression = '<%= name || "**未知**" %>';
    render(preview(`| 人物 | 状态 |\n| --- | --- |\n| ${expression} | 正常 |`));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2);
    expect(within(table).getAllByRole('cell')).toHaveLength(2);
    expect(within(table).getByRole('cell', { name: expression })).toBeInTheDocument();
  });

  it('preserves fenced and inline code examples exactly', () => {
    const example = '<% const example = `value`; %>';
    const { container } = render(preview(`\`\`\`ejs\n${example}\n\`\`\`\n\n\`@@private\` and \`${example.replaceAll('`', '')}\``));
    expect(container.querySelector('pre')).toHaveTextContent(example);
    expect(screen.queryByText("Tavern template directives")).not.toBeInTheDocument();
    expect(screen.getByText('@@private', { selector: 'code' })).toBeInTheDocument();
  });

  it('never executes template JavaScript or treats its HTML strings as markup', () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    try {
      render(preview('<% alert("executed"); %>\n\n<%- "<img src=https://untrusted.example/x.png>" %>\n\n## 正文'));
      expect(alert).not.toHaveBeenCalled();
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '正文' })).toBeInTheDocument();
    } finally { alert.mockRestore(); }
  });

  it('preserves quoted controls, nested list content and multiline template text', () => {
    const block = '<%\nconst text = `**不是加粗** | 模板`;\n\nconst other = 1;\n%>';
    render(preview(`> ${block.replaceAll('\n', '\n> ')}\n> **引用正文**\n\n- 道侣 <%= name %>\n  - 子项`));
    expect(screen.getByText('引用正文', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getByText('<%= name %>', { selector: 'code' })).toBeInTheDocument();
  });

  it('does not swallow following Markdown while a tag is being typed', () => {
    render(preview('<% const pending =\n\n## 正文标题\n\n正文段落'));
    expect(screen.getByRole('heading', { name: '正文标题' })).toBeInTheDocument();
    expect(screen.getByText('正文段落')).toBeInTheDocument();
  });

  it('keeps dynamic image labels readable and unresolved URLs inactive', () => {
    const { container } = render(preview('![<%= portraitName %>](https://example.com/<%= image %>)\n\n[资料](<%= link %>)\n\n![<%= otherName %>][portrait]\n\n[更多资料][dynamic]\n\n[portrait]: https://example.com/image.png\n[dynamic]: <%= target %>'));
    expect(container.textContent).toContain('<%= portraitName %>');
    expect(container.textContent).toContain('<%= otherName %>');
    expect(container.textContent).not.toContain('DAOYUANTEMPLATE');
    expect(container.querySelector('a[href]')).toBeNull();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
