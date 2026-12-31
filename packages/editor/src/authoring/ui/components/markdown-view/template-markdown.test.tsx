// @vitest-environment jsdom
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';
import { SafeMarkdown } from '@daoyuan/release-presentation/ui/SafeMarkdown';

afterEach(cleanup);

const t = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => translate(uiMessages, 'en', key, parameters);
const codeFold = (lines: string) => screen.getByText(t('templateCode', { lines })).closest('details')!;

/** Text of every code element, inline or fenced. */
const codeTexts = () => screen.queryAllByRole('code').map((code) => code.textContent?.trim());

const previews = {
  authoring: (source: string) => <AuthoringMarkdownPreview assets={[]} value={source} label="Preview" className="preview" emptyClassName="empty" emptyMessage="空" />,
  published: (source: string) => <SafeMarkdown source={source} allowedImageUrls={[]} />,
};

describe.each(Object.entries(previews))('%s template Markdown preview', (_name, preview) => {
  it('shows each branch of a condition as Markdown under its condition', () => {
    render(preview("# 妞妞寻友\n\n<% if (step === '收集线索') { %>\n- **收集线索**\n<% } else { %>\n> 继续调查\n<% } %>"));
    expect(screen.getByRole('heading', { name: '妞妞寻友' })).toBeInTheDocument();
    const first = screen.getByRole('group', { name: `${t('templateIf')} step === '收集线索'` });
    expect(within(first).getByRole('listitem')).toHaveTextContent('收集线索');
    expect(within(screen.getByRole('group', { name: t('templateElse') })).getByRole('blockquote')).toHaveTextContent('继续调查');
  });

  it('folds code that prints nothing and shows its lines when it opens', async () => {
    const code = ["@@if getvar('任务')", '@@private', "<% const step = getvar('目标'); %>"];
    render(preview(`${code.join('\n')}\n正文`));
    const fold = codeFold(t('codeLines', { count: 3 }));
    expect(fold).toHaveProperty('open', false);
    expect(screen.queryByRole('code')).not.toBeInTheDocument();

    fold.open = true;
    fireEvent(fold, new Event('toggle'));

    expect((await within(fold).findByRole('code')).textContent).toBe(code.join(''));
  });

  it('keeps pipes and Markdown punctuation inside inline expressions out of table layout', () => {
    const expression = 'name || "**未知**"';
    render(preview(`| 人物 | 状态 |\n| --- | --- |\n| <%= ${expression} %> | 正常 |`));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2);
    expect(within(table).getAllByRole('cell')).toHaveLength(2);
    expect(within(table).getByRole('cell', { name: expression })).toBeInTheDocument();
  });

  it('preserves fenced and inline code examples exactly', () => {
    const example = '<% const example = `value`; %>';
    render(preview(`\`\`\`ejs\n${example}\n\`\`\`\n\n\`@@private\` and \`${example.replaceAll('`', '')}\``));
    expect(codeTexts()).toEqual(expect.arrayContaining([example, '@@private']));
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
    expect(screen.getByRole('blockquote')).toContainElement(codeFold(t('codeLines', { count: 5 })));
    expect(screen.getAllByRole('strong').map((strong) => strong.textContent)).toEqual(['引用正文']);
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getByTitle('<%= name %>')).toHaveTextContent('name');
  });

  it('does not swallow following Markdown while a tag is being typed', () => {
    render(preview('<% const pending =\n\n## 正文标题\n\n正文段落'));
    expect(screen.getByRole('heading', { name: '正文标题' })).toBeInTheDocument();
    expect(screen.getByText('正文段落')).toBeInTheDocument();
  });

  it('keeps dynamic image labels readable and unresolved URLs inactive', () => {
    render(preview('![<%= portraitName %>](https://example.com/<%= image %>)\n\n[资料](<%= link %>)\n\n![<%= otherName %>][portrait]\n\n[更多资料][dynamic]\n\n[portrait]: https://example.com/image.png\n[dynamic]: <%= target %>'));
    expect(screen.getByText(/<%= portraitName %>/)).toBeInTheDocument();
    expect(screen.getByText(/<%= otherName %>/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('lists the names of the entries a template loads', () => {
    render(preview("<%- await getwi(null, '玄天界介绍') -%>\n<%- await getwi(null, '玄天界势力') -%>"));
    const list = screen.getByRole('group', { name: t('templateLoadsEntries', { count: 2 }) });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['玄天界介绍', '玄天界势力']);
  });
});
