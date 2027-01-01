'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Fragment, useMemo } from 'react';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useUpdatePreview } from '../data/release-data';
import { ChangeList, DraftViewStatus } from './ChangeList';
import { messages } from './messages';
import { updateChangeRows } from './update-changes';

/** Rows that one list shows. */
const LISTED_ROWS = 100;

/** What the saved Draft does to installs of the latest release, read when it is opened. */
export function UpdateChanges({ draftId, revision }: Readonly<{ draftId: string; revision: number | null }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const view = useUpdatePreview(draftId, revision);
  const preview = view.data;
  const rows = useMemo(() => preview && updateChangeRows(preview, locale), [preview, locale]);
  if (!preview || !rows) {
    return (
      <DraftViewStatus
        failure={(error) => presentWorkshopAuthoringFailure(error, translateCopy('updatechanges.failed'), locale)}
        loading={translateCopy('updatechanges.loading')}
        operation="get_update_preview"
        saved={revision !== null}
        view={view}
      />
    );
  }
  const { additions, baselineVersion, enabled: { newInstall, update }, overlapsTruncated } = preview;
  const baseline = { value1: baselineVersion ?? '—' };
  const installs: readonly (readonly [string, number])[] = [
    [translateCopy('updatechanges.newInstall'), newInstall],
    ...(update ? [
      [translateCopy('updatechanges.publishedDefaults', baseline), update.publishedDefaults],
      [translateCopy('updatechanges.allOff'), update.allOff],
      [translateCopy('updatechanges.unreadable'), update.unreadable],
    ] as const : []),
  ];
  const overlapTotal = overlapsTruncated ? `${rows.overlaps.length.toLocaleString(locale)}+` : rows.overlaps.length;
  const lists = [
    { title: translateCopy('updatechanges.entries'), help: translateCopy('updatechanges.entriesHelp'), rows: rows.entries, total: rows.entries.length },
    { title: translateCopy('updatechanges.overlaps'), help: translateCopy('updatechanges.overlapsHelp'), rows: rows.overlaps, total: overlapTotal },
    { title: translateCopy('updatechanges.unchecked'), help: translateCopy('updatechanges.uncheckedHelp'), rows: rows.unchecked, total: rows.unchecked.length },
  ].filter((list, index) => index === 0 || list.rows.length > 0);

  return (
    <div className="c-update">
      <p className="c-hint">{translateCopy('updatechanges.simulated', baseline)}</p>
      <dl className="c-kv c-update__installs">
        {installs.map(([label, count]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{translateCopy('updatechanges.enabledOf', { value1: count.toLocaleString(locale), value2: additions.toLocaleString(locale) })}</dd>
          </Fragment>
        ))}
      </dl>
      {lists.map(({ title, help, rows: listed, total }) => (
        <Fragment key={title}>
          <h5 className="c-update__title">
            {title}
            <HelpHint label={title} size="compact">{help}</HelpHint>
          </h5>
          <ChangeList rows={listed.slice(0, LISTED_ROWS)} title={title} total={total} />
        </Fragment>
      ))}
    </div>
  );
}
