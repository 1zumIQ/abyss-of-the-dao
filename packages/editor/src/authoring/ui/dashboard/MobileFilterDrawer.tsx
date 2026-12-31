'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@daoyuan/ui/select';
import { FilterSheet, FilterSheetSection } from '@daoyuan/ui/filter-sheet';
import { ArrowDownAZ, ArrowDownWideNarrow, Clock3, Layers3, RotateCcw } from 'lucide-react';

import {
  getSortCopy,
  getTypeCopy,
  type DashboardFilterMenuProps,
  type DashboardStageFilter,
} from './FilterMenu';
import { getDashboardStageCopy } from './StatusProgress';
import { workshopAuthoringDashboardStageSchemaV1 } from '@daoyuan/editor/authoring/domain';
import { AUTHORING_DASHBOARD_SORTS, AUTHORING_DASHBOARD_TYPE_FILTERS } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { messages } from './messages';

interface MobileFilterDrawerProps extends DashboardFilterMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReturnFocus: () => void;
  /** The filtered total, or null while it loads. */
  resultCount: number | null;
}

export function MobileFilterDrawer({
  open,
  onOpenChange,
  onReturnFocus,
  resultCount,
  activeFilterCount,
  onClearFilters,
  onSortChange,
  onStageChange,
  onTypeChange,
  sort,
  stage,
  type,
}: MobileFilterDrawerProps) {
  const { locale } = useLocale();
  const t = useTranslations(messages);
  const statusId = useId();

  return (
    <FilterSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('filtersAndSorting2')}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        onReturnFocus();
      }}
      footer={<>
        <Button type="button" variant="outline" disabled={activeFilterCount === 0} onClick={onClearFilters}>
          <RotateCcw aria-hidden="true" />
          {t('dashboardfiltermenu.resetConditions')}
        </Button>
        <Button type="button" onClick={() => onOpenChange(false)}>
          <span aria-live="polite">{t('dashboardfiltermenu.showWorks', { count: resultCount ?? '…' })}</span>
        </Button>
      </>}
    >
      <FilterSheetSection label={t('dashboardfiltermenu.packageType')} icon={<Layers3 aria-hidden="true" />}>
        <div className="c-segmented c-segmented--fill">
          {AUTHORING_DASHBOARD_TYPE_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              className="c-segmented__item"
              aria-pressed={type === value}
              onClick={() => onTypeChange(value)}
            >
              {getTypeCopy(locale)[value]}
            </button>
          ))}
        </div>
      </FilterSheetSection>
      <div className="c-filter-section">
        <label className="c-filter-section__label" htmlFor={statusId}>
          <Clock3 aria-hidden="true" />
          {t('dashboardfiltermenu.publicationStatus')}
        </label>
        <Select value={stage} onValueChange={(value) => onStageChange(value as DashboardStageFilter)}>
          <SelectTrigger id={statusId} className="c-dashboard-filter-sheet__status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="start" collisionPadding={16} className="c-dashboard-filter-sheet__statuses">
            <SelectGroup>
              <SelectItem value="all">{t('dashboardfiltermenu.allStatuses')}</SelectItem>
              {workshopAuthoringDashboardStageSchemaV1.options.map((value) => (
                <SelectItem key={value} value={value}>{getDashboardStageCopy(locale)[value]}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <FilterSheetSection label={t('dashboardfiltermenu.sortBy')} icon={<ArrowDownWideNarrow aria-hidden="true" />}>
        <div className="c-segmented c-segmented--fill">
          {AUTHORING_DASHBOARD_SORTS.map((value) => (
            <button
              key={value}
              type="button"
              className="c-segmented__item"
              aria-pressed={sort === value}
              onClick={() => onSortChange(value)}
            >
              {value === 'updated' ? <Clock3 aria-hidden="true" /> : <ArrowDownAZ aria-hidden="true" />}
              {getSortCopy(locale)[value]}
            </button>
          ))}
        </div>
      </FilterSheetSection>
    </FilterSheet>
  );
}
