'use client';

// These elements bring the template styles: a stylesheet of the server-rendered text around them
// would hold back every body until it loads, with template code or not.

import { Braces, ChevronDown } from 'lucide-react';
import { Children, Suspense, useId, useState, type ComponentProps } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { uiMessages } from '@daoyuan/ui/messages';
import styles from './template-markdown.module.css';

type TemplateElementProps<Tag extends 'div' | 'span' | 'details', Own = unknown> = ComponentProps<Tag> & Own;

type BranchProps = Readonly<{ part: 'if' | 'elseIf' | 'else'; test: string }>;

const branchWords = {
  block: { if: 'templateIf', elseIf: 'templateElseIf', else: 'templateElse' },
  inline: { if: 'templateInlineIf', elseIf: 'templateInlineElseIf', else: 'templateInlineElse' },
} as const;

function PlainLines({ source }: Readonly<{ source: string }>) {
  return <pre>{source}</pre>;
}

const CodeLines = lazyWithFallback(() => import('@daoyuan/ui/code-viewer'), (module) => module.CodeLines, () => PlainLines);

/** Code that prints nothing, folded to one line. Its lines are drawn once it opens. */
export function TemplateCode({ source, ...props }: TemplateElementProps<'details', { source: string }>) {
  const t = useTranslations(uiMessages);
  const [open, setOpen] = useState(false);
  const count = source.split('\n').length;
  return (
    <details {...props} className={styles.code} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Braces aria-hidden="true" />
        {t('templateCode', { lines: t(count === 1 ? 'codeLine' : 'codeLines', { count }) })}
        <ChevronDown aria-hidden="true" className={styles.chevron} />
      </summary>
      {open ? (
        <div className={styles.lines}>
          <Suspense fallback={<PlainLines source={source} />}><CodeLines language="ejs" source={source} /></Suspense>
        </div>
      ) : null}
    </details>
  );
}

export function TemplateOutput(props: ComponentProps<'code'>) {
  return <code {...props} className={styles.output} />;
}

export function TemplateCondition(props: ComponentProps<'div'>) {
  return <div {...props} className={styles.condition} />;
}

export function TemplateIndent(props: ComponentProps<'div'>) {
  return <div {...props} className={styles.indent} />;
}

export function TemplateBranch({ part, test, children, ...props }: TemplateElementProps<'div', BranchProps>) {
  const t = useTranslations(uiMessages);
  const labelId = useId();
  return (
    <div {...props} className={styles.branch} role="group" aria-labelledby={labelId}>
      <div className={styles.branchHead} data-template-label id={labelId}>
        <span>{t(branchWords.block[part])}</span>
        {test ? <> <code>{test}</code></> : null}
      </div>
      <div className={`c-markdown ${styles.branchBody}`}>{children}</div>
    </div>
  );
}

/** Without a `part` it continues a branch that a highlight cut, and the condition stands on the earlier piece. */
export function TemplateInlineBranch({ part, test, children, ...props }: TemplateElementProps<'span', Partial<BranchProps>>) {
  const t = useTranslations(uiMessages);
  return (
    <span {...props} className={styles.inlineBranch}>
      {part ? (
        <span className={styles.inlineLabel} data-template-label>
          {t(branchWords.inline[part])}{test ? <> <code>{test}</code></> : null}
        </span>
      ) : null}
      {children}
    </span>
  );
}

export function TemplateIncludes({ children, ...props }: TemplateElementProps<'div'>) {
  const t = useTranslations(uiMessages);
  const labelId = useId();
  const count = Children.count(children);
  return (
    <div {...props} className={styles.includes} role="group" aria-labelledby={labelId}>
      <div className={styles.includesLabel} data-template-label id={labelId}>
        {t(count === 1 ? 'templateLoadsEntry' : 'templateLoadsEntries', { count })}
      </div>
      <ol>{children}</ol>
    </div>
  );
}
