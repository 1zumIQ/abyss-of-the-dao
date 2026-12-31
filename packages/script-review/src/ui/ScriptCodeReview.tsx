'use client';

import { ChevronDown, ChevronUp, FileCode2, WrapText } from 'lucide-react';
import { Fragment, useId, useMemo, useState, type CSSProperties } from 'react';

import { useTranslations } from '@daoyuan/i18n/react';
import { DeferredMarkdown } from '@daoyuan/release-presentation/ui/DeferredMarkdown';
import {
  buildScriptReviewCodeHunks,
  buildScriptReviewSourceHunk,
  type ScriptReviewCodeHunk,
  type ScriptReviewCommentView,
  type ScriptReviewMarkedText,
} from '@daoyuan/script-review/domain/report-view';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockLineParts,
  CodeBlockTitle,
  useCodeTokens,
  type CodeTokenLines,
} from '@daoyuan/ui/code-block';

import { scriptReviewMessages } from './messages';
import { NO_IMAGES, RISK_BADGES, ScriptIdentity } from './ReportParts';
import { ScriptSource } from './ScriptSource';

function markedPlainText(text: ScriptReviewMarkedText): string {
  return text.segments.map((segment) => segment.text).join('');
}

function hunkLines(hunk: ScriptReviewCodeHunk) {
  return hunk.segments.flatMap(({ lines }) => lines);
}

/** Untrusted text as escaped React text: in its token colors where it has them, each hidden character as a visible marker. */
function MarkedText({ text, tokens }: Readonly<{ text: ScriptReviewMarkedText; tokens?: CodeTokenLines[number] }>) {
  const parts = text.segments.map((segment) => ({ text: segment.text, mark: segment.hidden }));
  return <CodeBlockLineParts markClassName="c-script-review-hidden" parts={parts} tokens={tokens} />;
}

/**
 * One tool or Agent comment under the code it cites. The title is escaped text;
 * the explanation is safe Markdown without images or raw HTML, whose local links
 * reach only this comment's own headings.
 */
function InlineComment({ attemptId, comment }: Readonly<{ attemptId: string; comment: ScriptReviewCommentView }>) {
  const t = useTranslations(scriptReviewMessages);
  const titleId = useId();
  return (
    <article aria-labelledby={titleId} className="c-script-review-comment" data-risk={comment.riskLevel}>
      <header className="c-script-review-comment__head">
        <Badge variant={RISK_BADGES[comment.riskLevel]}>{t(`risk.${comment.riskLevel}`)}</Badge>
        <p className="c-script-review-comment__title" id={titleId}><MarkedText text={comment.title} /></p>
        <p className="c-script-review-comment__meta">
          {t('comment.location', comment.location)}
          {' · '}
          {t(`comment.source.${comment.source}`)}
          {' · '}
          {t(`comment.${comment.evidence}`)}
        </p>
      </header>
      <DeferredMarkdown
        allowedImageUrls={NO_IMAGES}
        fragmentIdPrefix={`script-review-${attemptId}-comment-${comment.index}-`}
        source={comment.explanation}
      />
    </article>
  );
}

/** A hunk's code, colored as one text so tokens spanning its comments stay whole. */
function CodeHunk({ attemptId, hunk, wrap }: Readonly<{ attemptId: string; hunk: ScriptReviewCodeHunk; wrap: boolean }>) {
  const code = hunkLines(hunk).map(({ text }) => markedPlainText(text)).join('\n');
  const tokens = useCodeTokens(code, 'javascript');
  let lineIndex = 0;
  return (
    <>
      {hunk.segments.map(({ lines, comments }) => (
        <Fragment key={lines[0]!.number}>
          {/* The shared scroller holds keyboard focus, so a line never scrolls alone. */}
          <CodeBlockContent
            className="c-script-review-code__lines"
            lineNumbers
            startLine={lines[0]!.number}
            tabIndex={-1}
            wrap={wrap}
          >
            {lines.map(({ number, text, risk }) => {
              const lineTokens = tokens?.[lineIndex];
              lineIndex += 1;
              return (
                <CodeBlockLine
                  aria-current={risk === null ? undefined : 'location'}
                  key={number}
                  variant={risk === null ? 'default' : 'highlighted'}
                >
                  {markedPlainText(text) === '' ? null : <MarkedText text={text} tokens={lineTokens} />}
                </CodeBlockLine>
              );
            })}
          </CodeBlockContent>
          {comments.map((comment) => <InlineComment attemptId={attemptId} comment={comment} key={comment.index} />)}
        </Fragment>
      ))}
    </>
  );
}

/**
 * One view of a script with its comments between the lines: lines keep their
 * numbers in the script, cited rows are highlighted and syntax is colored.
 * Copying takes the code as shown, so a hidden character copies as its visible
 * marker. Only an original view has surroundings to show: derived files expire
 * with the attempt.
 */
function ViewCode({ attemptId, entryId, name, comments, source: submitted }: Readonly<{
  source: string | null | undefined;
  attemptId: string;
  entryId: string;
  name: string | null;
  comments: readonly ScriptReviewCommentView[];
}>) {
  const t = useTranslations(scriptReviewMessages);
  const titleId = useId();
  const [wrap, setWrap] = useState(false);
  const [expandedGaps, setExpandedGaps] = useState<ReadonlySet<number>>(() => new Set());
  const view = comments[0]!.view;
  const source = submitted ?? null;
  const { hunks, skippedAfter } = useMemo(() => buildScriptReviewCodeHunks(comments, source), [comments, source]);
  const parts = useMemo(() => {
    const sourceLines = source?.split('\n') ?? [];
    const result: {
      key: string;
      hunk: ScriptReviewCodeHunk | null;
      gap?: { first: number; count: number };
    }[] = [];
    function addGap(first: number, count: number) {
      result.push({
        key: `gap:${first}`,
        gap: { first, count },
        hunk: count === 1 || expandedGaps.has(first)
          ? buildScriptReviewSourceHunk(sourceLines, first, count)
          : null,
      });
    }
    hunks.forEach((hunk, index) => {
      if (hunk.inContext && hunk.skippedBefore > 0) {
        addGap(hunk.segments[0]!.lines[0]!.number - hunk.skippedBefore, hunk.skippedBefore);
      }
      result.push({ key: `hunk:${index}`, hunk });
    });
    if (skippedAfter > 0) addGap(sourceLines.length - skippedAfter + 1, skippedAfter);
    return result;
  }, [hunks, skippedAfter, source, expandedGaps]);
  const lines = parts.flatMap(({ hunk }) => hunk === null ? [] : hunkLines(hunk));
  const flagged = comments.some(({ title, snippet }) => title.flagged || snippet.flagged) || lines.some(({ text }) => text.flagged);
  const gutter = String(lines.reduce((last, { number }) => Math.max(last, number), 1)).length;
  const wrapLabel = t('comment.wrap');
  return (
    <section aria-labelledby={titleId}>
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle>
            <h4 className="c-script-review-code__heading" id={titleId}>
              <FileCode2 aria-hidden="true" />
              <ScriptIdentity entryId={entryId} name={name} />
              {' · '}
              {view.kind === 'original' ? t('view.original') : t('view.derived', { id: view.derivedViewId })}
            </h4>
          </CodeBlockTitle>
          <CodeBlockActions>
            <Button
              aria-label={wrapLabel}
              aria-pressed={wrap}
              onClick={() => { setWrap((current) => !current); }}
              size="icon-xs"
              type="button"
              variant={wrap ? 'secondary' : 'ghost'}
            >
              <WrapText aria-hidden="true" />
            </Button>
            <CodeBlockCopyButton type="button" value={lines.map(({ text }) => markedPlainText(text)).join('\n')} />
          </CodeBlockActions>
        </CodeBlockHeader>
        {flagged ? <p className="c-script-review-code__note" data-tone="warning">{t('comment.hidden')}</p> : null}
        {submitted !== undefined && hunks.some(({ inContext }) => !inContext) ? (
          <p className="c-script-review-code__note">{t('comment.excerptOnly')}</p>
        ) : null}
        {/* Focusable so keyboard users can scroll a long line. */}
        <div
          aria-label={t('comment.snippet')}
          className="c-script-review-code__scroller"
          data-wrap={wrap || undefined}
          dir="ltr"
          role="group"
          style={{ '--script-review-code-gutter': `${gutter}ch` } as CSSProperties}
          tabIndex={0}
        >
          <div className="c-script-review-code__rows">
            {parts.map(({ key, hunk, gap }) => (
              <Fragment key={key}>
                {gap && gap.count > 1 ? (
                  <Button
                    aria-controls={`${titleId}-${key}`}
                    aria-expanded={hunk !== null}
                    className="c-script-review-code__gap"
                    onClick={() => {
                      setExpandedGaps((current) => {
                        const next = new Set(current);
                        if (next.has(gap.first)) next.delete(gap.first);
                        else next.add(gap.first);
                        return next;
                      });
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {hunk === null ? <ChevronDown aria-hidden="true" data-icon="inline-start" /> : <ChevronUp aria-hidden="true" data-icon="inline-start" />}
                    {t(hunk === null ? 'comment.expand' : 'comment.collapse', { count: gap.count })}
                  </Button>
                ) : null}
                <div hidden={hunk === null} id={gap ? `${titleId}-${key}` : undefined}>
                  {hunk === null ? null : <CodeHunk attemptId={attemptId} hunk={hunk} wrap={wrap} />}
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      </CodeBlock>
    </section>
  );
}

function viewKey({ view }: ScriptReviewCommentView): string {
  return view.kind === 'original' ? 'original' : `derived:${view.derivedViewId}`;
}

/** A script's comments in one code block per view, original first. */
export function ScriptCodeReview({ attemptId, script }: Readonly<{
  attemptId: string;
  script: Readonly<{ entryId: string; name: string | null; comments: readonly ScriptReviewCommentView[] }>;
}>) {
  const views = useMemo(() => {
    const byView = new Map<string, ScriptReviewCommentView[]>();
    for (const comment of script.comments) {
      const comments = byView.get(viewKey(comment));
      if (comments === undefined) byView.set(viewKey(comment), [comment]);
      else comments.push(comment);
    }
    return byView;
  }, [script.comments]);
  return [...views].map(([key, comments]) => {
    const code = (source: string | null | undefined) => (
      <ViewCode attemptId={attemptId} comments={comments} entryId={script.entryId} name={script.name} source={source} />
    );
    return (
      <Fragment key={`${attemptId}:${key}`}>
        {comments[0]!.view.kind === 'original' ? <ScriptSource entryId={script.entryId}>{code}</ScriptSource> : code(null)}
      </Fragment>
    );
  });
}
