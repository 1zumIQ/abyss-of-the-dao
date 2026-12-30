'use client';

import { Braces, ChevronDown } from 'lucide-react';
import { Children, Suspense, useId, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { Markdown, type MarkdownProps, type MarkdownRemarkPlugins } from '@daoyuan/ui/markdown';
import { uiMessages } from '@daoyuan/ui/messages';
import styles from './template-markdown.module.css';

/** What Markdown gives each element: the syntax node beside its own properties. */
type TemplateElementProps<Tag extends 'div' | 'span' | 'code' | 'details' | 'li', Own = unknown> =
  ComponentProps<Tag> & { node?: unknown } & Own;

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
function TemplateCode({ node: _node, source, children: _children, ...props }: TemplateElementProps<'details', { source: string }>) {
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

function TemplateOutput({ node: _node, ...props }: TemplateElementProps<'code'>) {
  return <code {...props} className={styles.output} />;
}

function TemplateCondition({ node: _node, ...props }: TemplateElementProps<'div'>) {
  return <div {...props} className={styles.condition} />;
}

function TemplateBranch({ node: _node, part, test, children, ...props }: TemplateElementProps<'div', BranchProps>) {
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
function TemplateInlineBranch({ node: _node, part, test, children, ...props }: TemplateElementProps<'span', Partial<BranchProps>>) {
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

function TemplateIndent({ node: _node, ...props }: TemplateElementProps<'div'>) {
  return <div {...props} className={styles.indent} />;
}

function TemplateIncludes({ node: _node, children, ...props }: TemplateElementProps<'div'>) {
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

function TemplateInclude({ node: _node, name, ...props }: TemplateElementProps<'li', { name: string }>) {
  return <li {...props}><span>{name}</span></li>;
}

/** The elements a prepared template's plugin makes of its nodes. */
const templateComponents = {
  'template-code': TemplateCode,
  'template-output': TemplateOutput,
  'template-condition': TemplateCondition,
  'template-branch': TemplateBranch,
  'template-inline-branch': TemplateInlineBranch,
  'template-indent': TemplateIndent,
  'template-includes': TemplateIncludes,
  'template-include': TemplateInclude,
} satisfies Record<`template-${string}`, (props: never) => ReactNode>;

/** Render game content with its template code in view and the surface's link and image policy intact. */
export function TemplateMarkdown({
  prepareSource,
  source,
  className,
  components,
  remarkPlugins = [],
  skipHtml = true,
  ...props
}: Omit<MarkdownProps, 'skipHtml'> & {
  skipHtml?: boolean;
  /** Gives back the source with plugins for its template code, or without any when it has none. */
  prepareSource: (source: string) => { source: string; remarkPlugins: MarkdownRemarkPlugins };
}) {
  const prepared = useMemo(() => prepareSource(source), [prepareSource, source]);
  const outline = prepared.remarkPlugins.length > 0 ? styles.outline : undefined;
  return (
    <Markdown
      {...props}
      className={[className, outline].filter(Boolean).join(' ')}
      skipHtml={skipHtml}
      source={prepared.source}
      components={{ ...components, ...templateComponents }}
      remarkPlugins={[...prepared.remarkPlugins, ...remarkPlugins]}
    />
  );
}
