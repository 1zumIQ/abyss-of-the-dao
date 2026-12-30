'use client';

import { ChevronLeft, ChevronRight, WrapText } from 'lucide-react';
import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';
import { CodeBlockCopyButton, CodeBlockLineParts, useCodeTokens, type CodeLanguage, type CodeLinePart } from '@daoyuan/ui/code-block';
import { CODE_PAGE_LENGTH, codePages } from '@daoyuan/ui/code-pages';
import { formatBytes } from '@daoyuan/ui/format-bytes';
import { uiMessages } from '@daoyuan/ui/messages';
import styles from './code-viewer.module.css';

/** A quiet tool on a code viewer's head or foot. */
export function CodeViewerTool(props: Omit<ComponentProps<'button'>, 'className'>) {
  return <button type="button" {...props} className={styles.tool} />;
}

/** What a source is, in one line: its language, its size and, when it shows on one page, its lines. */
export function useSourceFacts(language: string | null, source: string, {
  countLines = source.length <= CODE_PAGE_LENGTH,
  byteLength,
}: Readonly<{
  countLines?: boolean;
  /** The size of the whole source, when `source` is only its beginning. */
  byteLength?: number;
}> = {}): string {
  const { locale } = useLocale();
  const t = useTranslations(uiMessages);
  return useMemo(() => {
    const lines = countLines ? source.split('\n').length : 0;
    return [
      language,
      formatBytes(byteLength ?? new TextEncoder().encode(source).byteLength, locale),
      lines > 0 ? t(lines === 1 ? 'codeLine' : 'codeLines', { count: lines.toLocaleString(locale) }) : null,
    ].filter((fact) => fact !== null).join(' · ');
  }, [byteLength, countLines, language, locale, source, t]);
}

type CodeLinesProps = Readonly<{
  source: string;
  language?: CodeLanguage;
  startLine?: number;
  wrap?: boolean;
  /** Cuts a line where the caller marks it. The parts together are the line. */
  markLine?: (line: string) => readonly CodeLinePart[];
}>;

/** Numbered lines of code, plain until their colours arrive. */
export function CodeLines({ source, language, startLine = 1, wrap = true, markLine }: CodeLinesProps) {
  const tokens = useCodeTokens(source, language);
  const lines = useMemo(() => source.split('\n'), [source]);
  return (
    <pre className={styles.lines} data-wrap={wrap || undefined} dir="ltr" tabIndex={wrap ? undefined : 0}>
      <code style={{ counterReset: `line ${startLine - 1}` }}>
        {lines.map((line, index) => (
          <span className={styles.line} key={index}>
            <span>
              {line === '' ? '\n' : (
                <CodeBlockLineParts
                  markClassName={styles.mark}
                  parts={markLine?.(line) ?? [{ text: line, mark: false }]}
                  tokens={tokens?.[index]}
                />
              )}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}

/**
 * One piece of source: its name and facts, wrapping and copying on a head that stays in view, and the code
 * itself. It never scrolls down on its own; the surface around it does. Code longer than a page is shown page by
 * page, and Copy still gives all of it. `children` replace the lines, for code a caller draws itself or none at all.
 */
export function CodeViewer({
  name,
  meta,
  source,
  language,
  copySource = source,
  actions,
  markLine,
  children,
  className,
}: Omit<CodeLinesProps, 'startLine' | 'wrap'> & Readonly<{
  name: string;
  meta?: ReactNode;
  /** What Copy gives when it is not the code shown; `null` offers no copy. */
  copySource?: string | null;
  /** Further tools, before wrapping and copying. */
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}>) {
  const t = useTranslations(uiMessages);
  const rootRef = useRef<HTMLDivElement>(null);
  const [wrap, setWrap] = useState(true);
  const [selected, setSelected] = useState(0);
  const pages = useMemo(() => codePages(source), [source]);
  const index = Math.min(selected, pages.length - 1);
  const page = pages[index]!;
  const show = (next: number) => {
    setSelected(next);
    rootRef.current?.scrollIntoView({ block: 'start' });
  };
  // The position is emphasised inside its sentence, wherever the language puts it.
  const [before, after] = t('codePart', { position: '\n', total: String(pages.length) }).split('\n');

  return (
    <div ref={rootRef} data-slot="code-viewer" className={cn(styles.viewer, className)} role="group" aria-label={name}>
      <div className={styles.head}>
        <h3 className={styles.name}>{name}</h3>
        <span className={styles.meta}>{meta}</span>
        <div className={styles.tools}>
          {actions}
          {children === undefined ? (
            <CodeViewerTool aria-label={t('wrapLines')} aria-pressed={wrap} title={t('wrapLines')} onClick={() => setWrap(!wrap)}>
              <WrapText aria-hidden="true" />
            </CodeViewerTool>
          ) : null}
          {copySource === null ? null : <CodeBlockCopyButton className={styles.tool} labelled value={copySource} />}
        </div>
      </div>
      {children ?? (
        <CodeLines language={language} markLine={markLine} source={page.source} startLine={page.startLine} wrap={wrap} />
      )}
      {children === undefined && pages.length > 1 ? (
        <div className={styles.foot}>
          <span className={styles.position} aria-live="polite">{before}<strong>{index + 1}</strong>{after}</span>
          <div className={styles.tools}>
            <CodeViewerTool disabled={index === 0} onClick={() => show(index - 1)}>
              <ChevronLeft aria-hidden="true" /><span>{t('previousPart')}</span>
            </CodeViewerTool>
            <CodeViewerTool disabled={index === pages.length - 1} onClick={() => show(index + 1)}>
              <span>{t('nextPart')}</span><ChevronRight aria-hidden="true" />
            </CodeViewerTool>
          </div>
        </div>
      ) : null}
    </div>
  );
}
