'use client';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import {
  forwardRef,
  type ComponentProps,
} from 'react';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '@daoyuan/ui/text-code-editor';

const MARKDOWN_SYNTAX_EXTENSIONS = [markdown()] as const;

// CodeMirror otherwise normalizes every CRLF to LF on the first edit.
// Splitting only on LF retains each original CR, even in mixed documents.
const EXACT_LINE_EXTENSIONS = [...MARKDOWN_SYNTAX_EXTENSIONS, EditorState.lineSeparator.of('\n')] as const;

export type MarkdownCodeEditorProps = Omit<
  ComponentProps<typeof TextCodeEditor>,
  'language' | 'syntaxExtensions'
>;

export const MarkdownCodeEditor = forwardRef<
  TextCodeEditorHandle,
  MarkdownCodeEditorProps
>(function MarkdownCodeEditor(props, ref) {
  return (
    <TextCodeEditor
      {...props}
      ref={ref}
      language="markdown"
      syntaxExtensions={props.value.includes('\r\n') ? EXACT_LINE_EXTENSIONS : MARKDOWN_SYNTAX_EXTENSIONS}
    />
  );
});
