'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { loadPagePart } from '@daoyuan/editor/authoring/ui/page-part';
import { Button } from '@daoyuan/ui/button';
import type { TextCodeEditorHandle } from '@daoyuan/ui/text-code-editor';
import type { MarkdownCodeEditor, MarkdownCodeEditorProps } from '@daoyuan/ui/text-code-editor/markdown';
import * as Effect from 'effect/Effect';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

import { messages } from '../messages';

type FocusPosition = Parameters<TextCodeEditorHandle['focusAt']>[0];
export type LazyMarkdownEditorHandle = Readonly<{
  /** Focuses the editor, at a position when one is given; while it loads, the text in its place. */
  focus(position?: FocusPosition | null): void;
}>;

/** The loaded editor, so that later entries open it at once. Only a browser effect sets it. */
let loadedEditor: typeof MarkdownCodeEditor | null = null;

/**
 * The Markdown editor, loaded after the page around it is usable. Until then,
 * and when it does not arrive, a read-only field in its place shows the text
 * under the same ID and name, so labels, issue navigation and the keyboard
 * reach it. Focus asked of that field moves on to the editor.
 */
export const LazyMarkdownEditor = forwardRef<LazyMarkdownEditorHandle, MarkdownCodeEditorProps>(
  function LazyMarkdownEditor(props, ref) {
    const t = useTranslations(messages);
    const [Editor, setEditor] = useState(() => loadedEditor);
    const [failed, setFailed] = useState(false);
    const editorRef = useRef<TextCodeEditorHandle>(null);
    const placeholderRef = useRef<HTMLTextAreaElement>(null);
    const pendingFocus = useRef<{ position: FocusPosition | null } | null>(null);

    useScopedEffect(() => (Editor !== null || failed ? undefined : loadPagePart(
      'markdown_editor',
      () => import('@daoyuan/ui/text-code-editor/markdown'),
    ).pipe(
      Effect.map((part) => {
        loadedEditor = part.MarkdownCodeEditor;
        setEditor(() => part.MarkdownCodeEditor);
      }),
      // The loader filed it; the author sees that it failed and can try again.
      Effect.catch(() => Effect.sync(() => { setFailed(true); })),
    )), [Editor, failed]);

    useEffect(() => {
      if (Editor === null) return undefined;
      // The editor creates its view while it commits; the next frame finds it.
      const frame = window.requestAnimationFrame(() => {
        const pending = pendingFocus.current;
        pendingFocus.current = null;
        if (pending?.position) editorRef.current?.focusAt(pending.position);
        else if (pending) editorRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }, [Editor]);

    useImperativeHandle(ref, () => ({
      focus(position = null) {
        const focused = position ? editorRef.current?.focusAt(position) : editorRef.current?.focus();
        if (focused) return;
        placeholderRef.current?.focus();
        pendingFocus.current = { position };
      },
    }), []);

    if (Editor !== null) return <Editor {...props} ref={editorRef} />;
    return (
      <>
        <textarea
          ref={placeholderRef}
          id={props.id}
          className={`${props.className ?? ''} c-code__placeholder`}
          value={props.value}
          readOnly
          disabled={props.disabled}
          aria-busy={!failed}
          aria-labelledby={props['aria-labelledby']}
          onFocus={() => { pendingFocus.current ??= { position: null }; }}
          onBlur={() => { pendingFocus.current = null; }}
        />
        {failed ? (
          <p className="c-code__failure" role="alert">
            {t('pagepart.couldNotLoad')}
            <Button type="button" size="sm" variant="outline" onClick={() => setFailed(false)}>
              {t('replacemententry.retry')}
            </Button>
          </p>
        ) : null}
      </>
    );
  },
);
