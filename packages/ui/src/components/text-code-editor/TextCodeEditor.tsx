'use client';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import { useLocale } from '@daoyuan/i18n/react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FocusEventHandler,
} from 'react';

import styles from './text-code-editor.module.css';
import { lineDiffMarks } from './line-diff-marks';
import { editorPhrases } from './messages';

type TextCodeEditorLanguage = 'markdown' | 'css' | 'regex' | 'text';

interface TextCodeEditorPosition {
  /** One-based line number, matching validation locators. */
  line: number;
  /** One-based column number. Defaults to the first column. */
  column?: number;
}

interface TextCodeEditorSelection {
  anchor: number;
  head: number;
  from: number;
  to: number;
  text: string;
}

export interface TextCodeEditorHandle {
  /** Focuses the editor without changing its selection. */
  focus(): boolean;
  /** Moves the primary cursor to a one-based line and column, then focuses it. */
  focusAt(position: TextCodeEditorPosition): boolean;
  /** Returns the current primary selection, or null before the editor mounts. */
  getSelection(): TextCodeEditorSelection | null;
  /** Replaces the primary selection and focuses the inserted text's end. */
  replaceSelection(text: string): boolean;
}

export interface TextCodeEditorProps {
  value: string;
  onChange(value: string): void;
  language?: TextCodeEditorLanguage;
  syntaxExtensions?: readonly Extension[];
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  id?: string;
  placeholder?: string;
  /**
   * Soft-wrap long lines. Defaults to on for markdown/text and off for
   * css/regex; pass explicitly to override the language default.
   */
  lineWrapping?: boolean;
  /**
   * Text to mark the value's changes against: changed lines, the changed
   * characters and removed lines, each block with its own Revert.
   */
  diffBase?: string;
  onBlur?: FocusEventHandler<HTMLDivElement>;
  onFocus?: FocusEventHandler<HTMLDivElement>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'grammar' | 'spelling';
}

const EMPTY_SYNTAX_EXTENSIONS: readonly Extension[] = [];

function clampInteger(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }

  return Math.min(Math.max(Math.trunc(value), minimum), maximum);
}

function positionOffset(view: EditorView, position: TextCodeEditorPosition): number {
  const lineNumber = clampInteger(position.line, 1, view.state.doc.lines);
  const line = view.state.doc.line(lineNumber);
  const column = clampInteger(position.column ?? 1, 1, line.length + 1);

  return line.from + column - 1;
}

export const TextCodeEditor = forwardRef<TextCodeEditorHandle, TextCodeEditorProps>(
  function TextCodeEditor(
    {
      value,
      onChange,
      language = 'text',
      syntaxExtensions = EMPTY_SYNTAX_EXTENSIONS,
      disabled = false,
      readOnly = false,
      className,
      id,
      placeholder,
      lineWrapping,
      diffBase,
      onBlur,
      onFocus,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
    },
    forwardedRef,
  ) {
    const { locale } = useLocale();
    const editorViewRef = useRef<EditorView | null>(null);
    const isReadOnly = disabled || readOnly;
    const [localeConfiguration] = useState(() => {
      const compartment = new Compartment();
      return { compartment, extension: compartment.of(EditorState.phrases.of(editorPhrases[locale])) };
    });

    useEffect(() => {
      editorViewRef.current?.dispatch({
        effects: localeConfiguration.compartment.reconfigure(EditorState.phrases.of(editorPhrases[locale])),
      });
    }, [localeConfiguration, locale]);

    const basicSetup = useMemo(() => ({
      allowMultipleSelections: false,
      autocompletion: false,
      closeBrackets: language === 'css',
      closeBracketsKeymap: language === 'css',
      completionKeymap: false,
      foldGutter: language === 'css' || language === 'markdown',
      lintKeymap: false,
      rectangularSelection: false,
    }), [language]);

    const diffMarks = useMemo(() => (diffBase === undefined ? [] : [lineDiffMarks(diffBase)]), [diffBase]);

    const extensions = useMemo(() => {
      const contentAttributes: Record<string, string> = {
        'aria-disabled': String(disabled),
        'aria-readonly': String(isReadOnly),
        'data-language': language,
      };

      if (id) contentAttributes.id = id;
      if (ariaLabel) contentAttributes['aria-label'] = ariaLabel;
      if (ariaLabelledBy) contentAttributes['aria-labelledby'] = ariaLabelledBy;
      if (ariaDescribedBy) contentAttributes['aria-describedby'] = ariaDescribedBy;
      if (ariaInvalid !== undefined) contentAttributes['aria-invalid'] = String(ariaInvalid);
      if (disabled) contentAttributes.tabindex = '-1';

      const wrap = lineWrapping ?? (language === 'markdown' || language === 'text');
      const wrapping = wrap ? [EditorView.lineWrapping] : [];

      return [
        ...syntaxExtensions,
        ...wrapping,
        ...diffMarks,
        localeConfiguration.extension,
        EditorView.contentAttributes.of(contentAttributes),
      ];
    }, [
      ariaDescribedBy,
      ariaInvalid,
      ariaLabel,
      ariaLabelledBy,
      diffMarks,
      disabled,
      id,
      isReadOnly,
      language,
      lineWrapping,
      localeConfiguration,
      syntaxExtensions,
    ]);

    const handleCreateEditor = useCallback((view: EditorView) => {
      editorViewRef.current = view;
    }, []);

    useEffect(
      () => () => {
        editorViewRef.current = null;
      },
      [],
    );

    useImperativeHandle(
      forwardedRef,
      () => ({
        focus() {
          const view = editorViewRef.current;
          if (!view || disabled) return false;

          view.focus();
          return true;
        },
        focusAt(position) {
          const view = editorViewRef.current;
          if (!view || disabled) return false;

          const anchor = positionOffset(view, position);
          view.dispatch({
            selection: { anchor },
            effects: EditorView.scrollIntoView(anchor, { x: 'nearest', y: 'center' }),
          });
          view.focus();
          return true;
        },
        getSelection() {
          const view = editorViewRef.current;
          if (!view) return null;

          const selection = view.state.selection.main;
          return {
            anchor: selection.anchor,
            head: selection.head,
            from: selection.from,
            to: selection.to,
            text: view.state.doc.sliceString(selection.from, selection.to),
          };
        },
        replaceSelection(text) {
          const view = editorViewRef.current;
          if (!view || isReadOnly) return false;

          const selection = view.state.selection.main;
          const anchor = selection.from + text.length;
          view.dispatch({
            changes: { from: selection.from, to: selection.to, insert: text },
            selection: { anchor },
            effects: EditorView.scrollIntoView(anchor, { x: 'nearest', y: 'nearest' }),
          });
          view.focus();
          return true;
        },
      }),
      [disabled, isReadOnly],
    );

    const rootClassName = className ? `${styles.root} ${className}` : styles.root;

    return (
      <CodeMirror
        value={value}
        onChange={onChange}
        onCreateEditor={handleCreateEditor}
        extensions={extensions}
        editable={!disabled}
        readOnly={isReadOnly}
        indentWithTab={false}
        placeholder={placeholder}
        theme="none"
        minHeight="var(--text-code-editor-min-height, 18rem)"
        maxHeight="var(--text-code-editor-max-height, 42rem)"
        basicSetup={basicSetup}
        className={rootClassName}
        data-disabled={disabled ? 'true' : undefined}
        data-readonly={isReadOnly ? 'true' : undefined}
        data-language={language}
        onBlur={onBlur}
        onFocus={onFocus}
      />
    );
  },
);
