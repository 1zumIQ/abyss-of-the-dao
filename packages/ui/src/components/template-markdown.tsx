'use client';

import { useMemo, type ComponentProps } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Markdown, type MarkdownProps, type MarkdownRemarkPlugins } from '@daoyuan/ui/markdown';
import { uiMessages } from '@daoyuan/ui/messages';
import styles from './template-markdown.module.css';

function TemplateCodeBlock({ children, node, ...props }: ComponentProps<'pre'> & {
  node?: { children: { type: string; properties?: { className?: unknown } }[] };
}) {
  const t = useTranslations(uiMessages);
  const classes = node?.children.find((child) => child.type === 'element')?.properties?.className;
  const label = Array.isArray(classes) && classes.includes('language-ejs-template') ? t('ejsTemplateCode')
    : Array.isArray(classes) && classes.includes('language-tavern-template') ? t('tavernTemplateDirectives') : null;
  const code = <pre {...props}>{children}</pre>;
  return label ? (
    <details className={styles.disclosure}>
      <summary className={styles.summary}>
        <span>{label}</span><span className={styles.hint}>{t('tavernTemplateHint')}</span>
      </summary>
      {code}
    </details>
  ) : code;
}

/** Render game content with template controls folded and the surface's link and image policy intact. */
export function TemplateMarkdown({
  prepareSource,
  source,
  components,
  remarkPlugins = [],
  skipHtml = true,
  ...props
}: Omit<MarkdownProps, 'skipHtml'> & {
  skipHtml?: boolean;
  prepareSource: (source: string) => { source: string; remarkPlugins: MarkdownRemarkPlugins };
}) {
  const prepared = useMemo(() => prepareSource(source), [prepareSource, source]);
  return (
    <Markdown
      {...props}
      skipHtml={skipHtml}
      source={prepared.source}
      components={{ ...components, pre: TemplateCodeBlock }}
      remarkPlugins={[...prepared.remarkPlugins, ...remarkPlugins]}
    />
  );
}
