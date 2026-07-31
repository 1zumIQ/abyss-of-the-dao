'use client';

import { markdown } from '@codemirror/lang-markdown';
import {
  forwardRef,
  type ComponentProps,
} from 'react';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from './TextCodeEditor';

const MARKDOWN_SYNTAX_EXTENSIONS = [markdown()] as const;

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
      syntaxExtensions={MARKDOWN_SYNTAX_EXTENSIONS}
    />
  );
});
