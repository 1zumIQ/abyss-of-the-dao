'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type { ConfigurationItemStatusV1, LocalPreviewBundle } from '@daoyuan/previewer/view-model';
import { ChevronLeft, ChevronRight, ChevronsUp, Layers } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { ConfigurationEntryGroup } from './ConfigurationItemDetail';
import styles from './configuration.module.css';

export interface ConfigurationCoreContents {
  bundles: ReadonlyMap<string, LocalPreviewBundle>;
  statuses: ReadonlyMap<string, ConfigurationItemStatusV1>;
  entryGroups: readonly ConfigurationEntryGroup[];
  retryGroups: (() => void) | null;
  selectedBundleId: string | null;
  selectedGroupId: string | null;
  onSelectBundle(id: string): void;
  onSelectGroup(id: string): void;
  onDetails(): void;
  onCollapse(): void;
}

const COLUMNS = 2;
const MAX_ROWS = 4;
const ROW_PITCH = 62;
const FRAME_CHROME = 94;
const PAGER_HEIGHT = 38;

/** Keep the chosen card on screen when the phone sheet changes how many rows fit.
 * Page by index within each section, without introducing a second scroll gesture on the canvas. */
export function useCorePage(contents: ConfigurationCoreContents | null, phone: boolean, availableHeight: number) {
  const bundles = contents?.bundles;
  const bundleIds = useMemo(() => bundles ? [...bundles.keys()] : [], [bundles]);
  const [position, setPosition] = useState({ groups: false, index: 0 });
  const selected = contents?.selectedBundleId ?? contents?.selectedGroupId ?? null;
  const [previous, setPrevious] = useState<string | null>(null);
  if (previous !== selected) setPrevious(selected);
  if (!contents) {
    if (position.groups || position.index) setPosition({ groups: false, index: 0 });
    return null;
  }
  const { entryGroups } = contents;
  if (selected && previous !== selected) {
    const groups = contents.selectedGroupId !== null;
    const index = groups ? entryGroups.findIndex(group => group.id === selected) : bundleIds.indexOf(selected);
    setPosition({ groups, index });
  }
  const groups = !bundleIds.length || (position.groups && entryGroups.length > 0);
  const count = groups ? entryGroups.length : bundleIds.length;
  const needed = Math.ceil(count / COLUMNS);
  const rowsThatFit = (extra: number) => Math.max(1, Math.min(MAX_ROWS, Math.floor((availableHeight - FRAME_CHROME - extra) / ROW_PITCH)));
  const paged = needed > rowsThatFit(0);
  const rows = paged ? rowsThatFit(PAGER_HEIGHT) : needed;
  const capacity = rows * COLUMNS;
  const start = Math.floor(Math.min(position.index, count - 1) / capacity) * capacity;
  const end = Math.min(start + capacity, count);
  return {
    width: phone ? 308 : 360,
    height: FRAME_CHROME + rows * ROW_PITCH + (paged ? PAGER_HEIGHT : 0),
    bundleIds,
    groups,
    start,
    end,
    count,
    capacity,
    setPosition,
  };
}

export function ConfigurationCoreFrame({ contents, page, name, version, labelOf }: Readonly<{
  contents: ConfigurationCoreContents;
  page: NonNullable<ReturnType<typeof useCorePage>>;
  name: string;
  version: string | null;
  labelOf(id: string): string;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const { bundles, entryGroups, statuses, onCollapse, onDetails, selectedBundleId, selectedGroupId } = contents;
  const { groups, bundleIds, start, end, count, capacity, setPosition } = page;
  const section = (showGroups: boolean, title: string, total: number) => total > 0 && (
    <button
      aria-label={title}
      aria-pressed={groups === showGroups}
      onClick={() => setPosition({ groups: showGroups, index: 0 })}
      type="button"
    >
      {title}<span>{total}</span>
    </button>
  );
  const card = (id: string, title: string, status: string, tone: ConfigurationItemStatusV1, description?: string) => (
    <button
      aria-pressed={id === (groups ? selectedGroupId : selectedBundleId)}
      className={styles.coreTile}
      key={id}
      onClick={() => (groups ? contents.onSelectGroup : contents.onSelectBundle)(id)}
      title={description ? `${title} · ${description}` : title}
      type="button"
    >
      <span className={styles.card__name}>{title}</span>
      <span className={styles.card__status}>
        <span aria-hidden="true" className={styles.dot} data-tone={tone} />
        <span data-tone={tone}>{status}</span>
      </span>
    </button>
  );

  return (
    <div aria-label={t('core.contents', { name })} className={styles.coreFrame} role="group">
      <div className={styles.coreHead}>
        <button aria-label={t('core.details', { name })} onClick={onDetails} type="button">
          <Layers aria-hidden="true" />
          <b>{name}</b>
          {version && <code>{version}</code>}
          <span>{t('inspector.details')}</span>
          <ChevronRight aria-hidden="true" />
        </button>
        <button aria-expanded="true" aria-label={t('core.collapse', { name })} onClick={onCollapse} type="button">
          <ChevronsUp aria-hidden="true" />
        </button>
      </div>
      <div className={styles.coreSections}>
        {section(false, t('bundle.title'), bundles.size)}
        {contents.retryGroups
          ? <button onClick={contents.retryGroups} type="button">{t('core.retryGroups')}</button>
          : section(true, t('entryGroup.kindPlural'), entryGroups.length)}
      </div>
      <div className={styles.coreGrid} key={`${groups}:${start}`}>
        {groups ? entryGroups.slice(start, end).map(group => card(
          group.id,
          group.displayName,
          t('entryGroup.enabled', { enabled: group.enabledCount, total: group.totalCount }),
          group.unavailableEntryIds.length ? 'warning' : !group.enabledCount ? 'inactive' : group.enabledCount < group.totalCount ? 'warning' : 'ok',
          group.description,
        )) : bundleIds.slice(start, end).map(id => {
          const bundle = bundles.get(id)!;
          const tone = statuses.get(id) ?? (bundle.installed ? 'ok' : 'inactive');
          const status = tone === 'action' ? t('status.action')
            : !bundle.installed ? t('bundle.absent')
              : `${t('bundle.installed')} · ${t('adjustments.entries', { count: bundle.entries.length })}`;
          return card(id, labelOf(id), status, tone);
        })}
      </div>
      {count > capacity && (
        <div className={styles.corePager}>
          <button aria-label={t('inspector.previousPage')} className={styles.ibtn} disabled={!start}
            onClick={() => setPosition({ groups, index: start - capacity })} type="button">
            <ChevronLeft aria-hidden="true" />
          </button>
          <span aria-live="polite">{t('list.range', { start: start + 1, end, total: count })}</span>
          <button aria-label={t('inspector.nextPage')} className={styles.ibtn} disabled={end >= count}
            onClick={() => setPosition({ groups, index: end })} type="button">
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
