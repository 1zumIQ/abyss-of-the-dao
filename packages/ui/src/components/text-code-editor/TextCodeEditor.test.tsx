// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';

import { MarkdownCodeEditor } from './MarkdownCodeEditor';
import type { TextCodeEditorHandle } from './TextCodeEditor';

const authoredText = `# Workshop 公告

Tonight maintenance.
Please save your work.`;

function LocaleSwitch() {
  const { locale, setLocale } = useLocale();
  return <button onClick={() => setLocale(locale === 'en' ? 'zh' : 'en')}>Switch language</button>;
}

function openSearch() {
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Notification body' }), { key: 'f', code: 'KeyF', ctrlKey: true });
}

describe('TextCodeEditor localization', () => {
  beforeEach(() => { setClientLocale('en'); });
  afterEach(() => { cleanup(); setClientLocale('en'); });

  it('translates enabled editor controls and keeps authored text and selection when switching language', async () => {
    const editor = createRef<TextCodeEditorHandle>();
    function Editor() {
      const [body, setBody] = useState(authoredText);
      return <><LocaleSwitch /><MarkdownCodeEditor ref={editor} value={body} onChange={setBody} aria-label="Notification body" /></>;
    }
    render(<LocaleProvider initialLocale="en"><Editor /></LocaleProvider>);
    await waitFor(() => expect(editor.current?.getSelection()).toBeTruthy());
    act(() => { editor.current?.focusAt({ line: 3, column: 4 }); });
    const selection = editor.current?.getSelection();
    openSearch();
    const find = await screen.findByRole('textbox', { name: 'Find' });
    fireEvent.change(find, { target: { value: 'maintenance' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Replace' }), { target: { value: 'updates' } });

    fireEvent.click(screen.getByRole('button', { name: 'Switch language' }));
    expect(await screen.findByRole('textbox', { name: '查找' })).toHaveValue('maintenance');
    expect(screen.getByRole('textbox', { name: '替换' })).toHaveValue('updates');
    expect(screen.getByRole('button', { name: '全部替换' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '区分大小写' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '正则表达式' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '全字匹配' })).toBeInTheDocument();
    expect(screen.getAllByTitle('折叠行').length).toBeGreaterThan(0);
    expect(editor.current?.getSelection()).toEqual(selection);
    expect(screen.getByRole('textbox', { name: 'Notification body' })).toHaveTextContent('Workshop 公告');
    expect(screen.getByRole('textbox', { name: 'Notification body' })).toHaveTextContent('Tonight maintenance.');

    fireEvent.click(screen.getByRole('button', { name: 'Switch language' }));
    expect(await screen.findByRole('textbox', { name: 'Find' })).toHaveValue('maintenance');
    expect(screen.getByRole('button', { name: 'replace all' })).toBeInTheDocument();
    expect(screen.getAllByTitle('Fold line').length).toBeGreaterThan(0);
    expect(editor.current?.getSelection()).toEqual(selection);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Notification body' }), { key: 'a', code: 'KeyA', ctrlKey: true });
    expect(editor.current?.getSelection()?.text).toBe(authoredText);
    fireEvent.click(screen.getByRole('button', { name: 'Switch language' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Notification body' }), { key: 'Backspace', code: 'Backspace' });
    expect(await screen.findByText('已删除所选内容')).toBeInTheDocument();
  });

  it('preserves untouched CRLF and LF lines when editing a mixed source', async () => {
    const editor = createRef<TextCodeEditorHandle>();
    let value = 'First\r\nSecond\nLast';
    render(<LocaleProvider initialLocale="en"><MarkdownCodeEditor ref={editor} value={value} onChange={next => { value = next; }} /></LocaleProvider>);
    await waitFor(() => expect(editor.current?.getSelection()).toBeTruthy());
    act(() => {
      editor.current!.focusAt({ line: 2 });
      editor.current!.replaceSelection('New ');
    });
    expect(value).toBe('First\r\nNew Second\nLast');
  });

  it('opens search and line navigation in Chinese for an initially Chinese page', async () => {
    setClientLocale('zh');
    render(<LocaleProvider initialLocale="zh"><MarkdownCodeEditor value={authoredText} onChange={() => undefined} aria-label="Notification body" /></LocaleProvider>);
    openSearch();
    expect(await screen.findByRole('textbox', { name: '查找' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Notification body' }), { key: 'g', code: 'KeyG', altKey: true, ctrlKey: true });
    expect(await screen.findByRole('textbox', { name: '跳转到行:' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跳转' })).toBeInTheDocument();
  });
});

describe('TextCodeEditor changes against a base text', () => {
  afterEach(() => { cleanup(); });

  it('marks changed lines and removed lines, and reverts one block at a time', async () => {
    let value = 'a\nB changed\nc';
    function Editor() {
      const [body, setBody] = useState(value);
      return <MarkdownCodeEditor value={body} onChange={(next) => { value = next; setBody(next); }} diffBase={'a\nb\nc\nd'} aria-label="Body" />;
    }
    const { container } = render(<LocaleProvider initialLocale="en"><Editor /></LocaleProvider>);
    await waitFor(() => expect(container.querySelectorAll('.cm-diff-line')).toHaveLength(1));
    expect(container.querySelector('.cm-diff-word')).toHaveTextContent('B');
    // A changed line and a removal at the end: each opens its removed line.
    const marks = screen.getAllByRole('button', { name: 'Show the removed line' });
    expect(marks).toHaveLength(2);

    fireEvent.focus(marks[0]!);
    const panel = screen.getAllByRole('dialog', { name: 'Removed lines' })[0]!;
    await waitFor(() => expect(panel).toHaveClass('is-open'));
    expect(panel).toHaveTextContent('Removed 1 line');
    expect(marks[0]).toHaveAttribute('aria-expanded', 'true');
    fireEvent.blur(marks[0]!);
    await waitFor(() => expect(marks[0]).toHaveAttribute('aria-expanded', 'false'));

    fireEvent.click(within(panel).getByRole('button', { name: 'Revert this change' }));
    await waitFor(() => expect(value).toBe('a\nb\nc'));
    expect(container.querySelectorAll('.cm-diff-line')).toHaveLength(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Revert this change' })[0]!);
    await waitFor(() => expect(value).toBe('a\nb\nc\nd'));
    expect(screen.queryByRole('button', { name: /removed line/u })).toBeNull();
  });
});
