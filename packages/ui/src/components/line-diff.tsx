'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { cn } from '@daoyuan/ui/cn';
import type { LineDiffBlock, LineDiffRow } from '@daoyuan/ui/line-diff/model';
import { uiMessages } from '@daoyuan/ui/messages';
import type { ReactNode } from 'react';

const SIGNS = { same: '', del: '−', ins: '+' } as const;

/**
 * The shared line diff: one row per line with its number in the new text, a
 * sign and the text, removed lines red, added lines green and the changed
 * characters inside a paired line marked more strongly. `revert` renders a
 * control on each block's first row; `blocks` resolves a row's block for it.
 */
export function LineDiff({
  blocks,
  className,
  label,
  revert,
  rows,
}: Readonly<{
  rows: readonly LineDiffRow[];
  blocks?: readonly LineDiffBlock[];
  revert?: (block: LineDiffBlock) => ReactNode;
  className?: string;
  label?: string;
}>) {
  const t = useTranslations(uiMessages);
  return (
    <div className={cn('c-line-diff', className)} role="group" aria-label={label ?? t('lineChanges')}>
      {rows.map((row, index) => {
        if (row.kind === 'gap') {
          return (
            <div key={index} className="c-line-diff__row" data-kind="gap">
              <span>{row.count === 1 ? t('unchangedLine') : t('unchangedLines', { count: String(row.count) })}</span>
            </div>
          );
        }
        if (row.kind === 'head') {
          return (
            <div key={index} className="c-line-diff__row" data-kind="head">
              <span>{row.title}</span>
              {row.detail ? <small>{row.detail}</small> : null}
            </div>
          );
        }
        const { line } = row;
        const block = line.first && line.block !== null ? blocks?.[line.block] : undefined;
        const marked = line.kind === 'del' ? 'c-line-diff__del' : 'c-line-diff__ins';
        return (
          <div key={index} className="c-line-diff__row" data-kind={line.kind}>
            <span className="c-line-diff__no">{line.number ?? ''}</span>
            <span className="c-line-diff__sign" aria-hidden="true">{SIGNS[line.kind]}</span>
            <span className="c-line-diff__text">
              {line.parts.map((part, at) => (
                <span key={at} className={part.marked ? marked : undefined}>{part.text || (line.parts.length === 1 ? ' ' : '')}</span>
              ))}
            </span>
            {block && revert ? <span className="c-line-diff__revert">{revert(block)}</span> : null}
          </div>
        );
      })}
    </div>
  );
}
