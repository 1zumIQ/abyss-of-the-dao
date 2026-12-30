'use client';

import { hasTemplateCode } from '@daoyuan/content/template-markdown';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { entryFieldLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { SafeMarkdown } from '@daoyuan/release-presentation/ui/SafeMarkdown';
import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';
import { TemplateSourceSwitch } from '@daoyuan/ui/template-source';
import { useMemo, type ComponentProps } from 'react';

import styles from './entry-preview.module.css';

/**
 * The longest text drawn as Markdown. The densest text of this length, one-letter list items, takes about 0.4 s to
 * draw; at twice the length it takes up to 3 s. The longest entry of a card is about a third of it.
 */
const READING_LENGTH = 32 * 1024;

/** Whether an entry's text shows as Markdown, which leaves parts of it out, and not as its source. */
export function readsAsMarkdown(source: string): boolean {
  return source !== '' && source.length <= READING_LENGTH;
}

function LongEntryText({ source }: Readonly<{ source: string }>) {
  const { locale } = useLocale();
  const facts = useSourceFacts(null, source);
  return (
    <CodeViewer
      className={styles.code}
      name={entryFieldLabel('/worldbook/content', locale)}
      meta={facts}
      source={source}
      language="ejs"
    />
  );
}

/** An entry's text: read as Markdown, with its source beside it when it holds template code. Longer text stays source. */
export function EntryText({ source, ...markdown }: Omit<ComponentProps<typeof SafeMarkdown>, 'bounded' | 'className'>) {
  const t = useTranslations(releasePresentationMessages);
  const readable = readsAsMarkdown(source);
  const readsTemplate = useMemo(() => readable && hasTemplateCode(source), [readable, source]);
  if (source === '') return <p className={styles.note} role="status">{t('this_entry_has_no_content')}</p>;
  if (!readable) return <LongEntryText source={source} />;
  const text = <SafeMarkdown {...markdown} bounded source={source} />;
  return readsTemplate ? <TemplateSourceSwitch source={source}>{text}</TemplateSourceSwitch> : text;
}
