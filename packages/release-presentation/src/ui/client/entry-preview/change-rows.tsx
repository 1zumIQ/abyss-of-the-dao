'use client';

import { useLocale } from '@daoyuan/i18n/react';
import { entryFieldLabel, type entryFieldValue } from '@daoyuan/release-presentation/domain/entry-fields';
import type { TextDiff } from '@daoyuan/release-presentation/domain/text-patch-diff';
import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';
import { LineDiff } from '@daoyuan/ui/line-diff';
import type { ReactNode } from 'react';

import styles from './entry-preview.module.css';

/** The changed fields of an entry, each a row that names its field. */
export function ChangeList({ children }: Readonly<{ children: ReactNode }>) {
  return <ol className={styles.changes}>{children}</ol>;
}

type ChangeRowHead = Readonly<{
  pointer: string;
  /** The changed thing's name, when it is not an entry field its path names. */
  label?: string;
}>;

/** One changed field: its name and path, what happened to it, and below them what is too long to say there. */
export function ChangeRow({ label, pointer, value, children }: ChangeRowHead & Readonly<{
  value: ReactNode;
  children?: ReactNode;
}>) {
  const { locale } = useLocale();
  return (
    <li>
      <div className={styles.changeHead}>
        <h4>{label ?? entryFieldLabel(pointer, locale)}</h4>
        <code>{pointer || '/'}</code>
        <span>{value}</span>
      </div>
      {children}
    </li>
  );
}

/** A value of a changed field on lines of its own, under the name of the side it is on. */
export function ChangedSource({ name, value: { language, phrase, source } }: Readonly<{
  name: string;
  value: ReturnType<typeof entryFieldValue>;
}>) {
  const facts = useSourceFacts(language === 'json' ? 'JSON' : null, source);
  return source === ''
    ? <CodeViewer className={styles.code} name={name} source="" copySource={null}><p className={styles.empty}>{phrase}</p></CodeViewer>
    : <CodeViewer className={styles.code} name={name} meta={facts} source={source} language={language} />;
}

/** An edited text: how many lines it adds and removes, and the lines themselves. */
export function TextChangeRow({ diff, ...head }: ChangeRowHead & Readonly<{ diff: TextDiff }>) {
  return (
    <ChangeRow
      {...head}
      value={<><span data-tone="added">+{diff.added}</span>{' '}<span data-tone="removed">−{diff.removed}</span></>}
    >
      <LineDiff className={styles.diff} rows={diff.rows} />
    </ChangeRow>
  );
}
