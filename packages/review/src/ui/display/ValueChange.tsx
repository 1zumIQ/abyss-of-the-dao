'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import type { ReviewJsonValueChangeV1 } from '@daoyuan/domain/content-diff';
import { entryFieldValue } from '@daoyuan/release-presentation/domain/entry-fields';
import { textDiff } from '@daoyuan/release-presentation/domain/text-patch-diff';
import { ChangedSource, ChangeRow, TextChangeRow } from '@daoyuan/release-presentation/ui/client/entry-preview/change-rows';

import { useMemo } from 'react';

type ValueChangeKind = ReviewJsonValueChangeV1['kind'];

const CHANGE_TONE = {
  added: 'added',
  removed: 'removed',
  changed: undefined,
} as const satisfies Record<ValueChangeKind, string | undefined>;

/** What happened to a changed thing, in its tone. */
export function ChangeWord({ kind }: Readonly<{ kind: ValueChangeKind }>) {
  const translateCopy = useTranslations(messages);
  return <span data-tone={CHANGE_TONE[kind]}>{translateCopy(`valuechange.${kind}`)}</span>;
}

/** An edited, added or removed text, as a line diff. */
export function TextChange({ after, before, ...head }: Readonly<{
  after: string | null;
  before: string | null;
  label?: string;
  pointer: string;
}>) {
  return <TextChangeRow {...head} diff={useMemo(() => textDiff(before, after), [after, before])} />;
}

/**
 * One changed field with its values. Short values read beside the field's
 * name, longer text as a line diff unless `diffText` is off, and any other
 * value whole, each side under its own name.
 */
export function ValueChange({ change, diffText = true, sides }: Readonly<{
  change: ReviewJsonValueChangeV1;
  diffText?: boolean;
  sides: Readonly<{ before: string; after: string }>;
}>) {
  const { locale } = useLocale();
  const values = {
    before: 'before' in change ? entryFieldValue(change.pointer, change.before, locale) : null,
    after: 'after' in change ? entryFieldValue(change.pointer, change.after, locale) : null,
  };
  const present = [values.before, values.after].flatMap((value) => value ?? []);
  // A side too long to read inline takes the other one with it, so each stands under its own name.
  const inline = present.every(({ phrase }) => phrase !== null);
  const before = 'before' in change ? change.before : null;
  const after = 'after' in change ? change.after : null;
  const text = [before, after].every((value) => value === null || typeof value === 'string');
  if (!inline && text && diffText) {
    return <TextChange after={after as string | null} before={before as string | null} pointer={change.pointer} />;
  }
  return (
    <ChangeRow
      pointer={change.pointer}
      value={(
        <>
          <ChangeWord kind={change.kind} />
          {inline ? ` ${present.map(({ phrase }) => phrase).join(' → ')}` : null}
        </>
      )}
    >
      {values.before && !inline ? <ChangedSource name={sides.before} value={values.before} /> : null}
      {values.after && !inline ? <ChangedSource name={sides.after} value={values.after} /> : null}
    </ChangeRow>
  );
}
