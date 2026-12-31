'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Notice } from '@daoyuan/ui/notice';

import { formatAbsoluteTime } from '@daoyuan/release-presentation/domain/format-time';

import { messages } from './messages';

/*
 * The desk's own pieces of the administration list vocabulary; its lists, rows and identities are
 * the shared administration list components.
 */

/**
 * Names the rows of a desk page that failed verification. They are listed by ID and time only
 * and open nothing, so the page says it is incomplete without trusting what failed, and a
 * reviewer can pass the IDs to an operator.
 */
export function DeskUnavailableRows({
  rows,
}: Readonly<{
  rows: readonly Readonly<{ id: string; at: string }>[];
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  if (rows.length === 0) return null;
  return (
    <Notice
      title={translateCopy(
        rows.length === 1 ? 'desklist.unavailableRow' : 'desklist.unavailableRows',
        { count: rows.length },
      )}
      tone="warning"
    >
      <p>{translateCopy('desklist.unavailableRowsHelp')}</p>
      <ul className="c-review-desk__unavailable">
        {rows.map((row) => (
          <li key={row.id}>
            <code>{row.id}</code>
            {' · '}
            <time dateTime={row.at}>{formatAbsoluteTime(row.at, locale)}</time>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
