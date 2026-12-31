'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { entryFieldLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { entryKindLabel, type ReleasePreviewKind } from '@daoyuan/release-presentation/domain/entry-kinds';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';
import { BookOpen, Braces, ChevronDown, Code, Flag, Regex, User, type LucideIcon } from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';

import styles from './entry-preview.module.css';

const BADGE_CLASS_NAME = `c-lore__badge ${styles.badge}`;

/** What the preview shows, leading its badge row. */
export function LeadingBadge({ icon: Icon, children }: Readonly<{ icon: LucideIcon; children: ReactNode }>) {
  return <span className={BADGE_CLASS_NAME} data-kind=""><Icon aria-hidden="true" />{children}</span>;
}

const KIND_ICONS = {
  worldbook: BookOpen, character: User, regex: Regex, script: Code, style: Braces, openingPreset: Flag,
} satisfies Record<ReleasePreviewKind, LucideIcon>;

export function KindBadge({ kind }: Readonly<{ kind: ReleasePreviewKind }>) {
  const { locale } = useLocale();
  return <LeadingBadge icon={KIND_ICONS[kind]}>{entryKindLabel(kind, locale)}</LeadingBadge>;
}

/** Plain metadata, or a switch with `on` set. */
export function EntryBadge({ on, children }: Readonly<{ on?: boolean; children: ReactNode }>) {
  return <span className={BADGE_CLASS_NAME} data-on={on}>{children}</span>;
}

export function FactsPanel({ columns, children }: Readonly<{ columns: number; children: ReactNode }>) {
  return <dl className={styles.facts} style={{ '--columns': columns } as CSSProperties}>{children}</dl>;
}

/** One fact; `span` columns wide on a desktop, and a wide one fills its row on a phone. */
export function Fact({ label, span, wide = span !== undefined, children }: Readonly<{
  label: string;
  span?: number;
  wide?: boolean;
  children: ReactNode;
}>) {
  return (
    <div className={styles.fact} data-wide={wide || undefined} style={{ '--span': span } as CSSProperties}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function KeywordPanel({ keywords }: Readonly<{ keywords: readonly string[] }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  if (keywords.length === 0) return null;
  const count = String(keywords.length);
  return (
    <div className={styles.keywords}>
      <span aria-hidden="true" className={styles.keywordsLabel}>{entryFieldLabel('/worldbook/keys', locale)}<span>{count}</span></span>
      <ul aria-label={t('entry_keyword_count', { value1: count })}>
        {/* Authors may repeat a keyword; its place is its identity. */}
        {keywords.map((keyword, index) => <li key={index}>{keyword}</li>)}
      </ul>
    </div>
  );
}

/** A group that states what it holds before it opens, and draws it only then: a source takes long to draw. */
export function Fold({ name, hint, open = false, children }: Readonly<{
  name: string;
  hint: string;
  /** Rendered open, for a group that is all a page can show. */
  open?: boolean;
  children: ReactNode;
}>) {
  const [opened, setOpened] = useState(open);
  return (
    <details className={styles.fold} open={open}>
      {/* The click comes before the group opens, so it never shows empty as it would from `toggle`. */}
      <summary onClick={() => setOpened(true)}><b>{name}</b><span>{hint}</span><ChevronDown aria-hidden="true" /></summary>
      {opened ? children : null}
    </details>
  );
}

export function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return <section className={styles.section}><h3>{title}</h3>{children}</section>;
}

/** A source of secondary interest, whose fold states its format and size. */
export function SourceFold({ name, format, source, open }: Readonly<{
  name: string;
  format: 'JSON' | 'Diff' | 'Markdown';
  source: string;
  open?: boolean;
}>) {
  return (
    <Fold name={name} hint={useSourceFacts(format, source, { countLines: false })} open={open}>
      <CodeViewer className={styles.code} name={format} source={source} language={format === 'JSON' ? 'json' : undefined} />
    </Fold>
  );
}

/** Whether an entry with a switch of its own starts on. */
export function DefaultSwitchBadge({ on }: Readonly<{ on: boolean }>) {
  const t = useTranslations(releasePresentationMessages);
  return <EntryBadge on={on}>{t(on ? 'enabled_by_default' : 'disabled_by_default')}</EntryBadge>;
}
