'use client';
import { css } from '@codemirror/lang-css';
import {
  forwardRef,
  type ComponentProps,
} from 'react';

import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '@daoyuan/ui/text-code-editor';

const CSS_SYNTAX_EXTENSIONS = [css()] as const;

export type CssCodeEditorProps = Omit<
  ComponentProps<typeof TextCodeEditor>,
  'language' | 'syntaxExtensions'
>;

export const CssCodeEditor = forwardRef<
  TextCodeEditorHandle,
  CssCodeEditorProps
>(function CssCodeEditor(props, ref) {
  return (
    <TextCodeEditor
      {...props}
      ref={ref}
      language="css"
      syntaxExtensions={CSS_SYNTAX_EXTENSIONS}
    />
  );
});
