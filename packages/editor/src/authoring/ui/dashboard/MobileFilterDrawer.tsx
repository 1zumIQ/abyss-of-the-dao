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
import {
  WorkshopBottomDrawer,
  WorkshopBottomDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { ArrowDownAZ, ArrowDownWideNarrow, Clock3, Layers3, RotateCcw } from 'lucide-react';

import {
  getSortCopy,
  getTypeCopy,
  type DashboardFilterMenuProps,
  type DashboardStageFilter,
} from './FilterMenu';
import { DASHBOARD_STAGE_OPTIONS, getDashboardStageCopy } from './StatusProgress';
import { messages } from './messages';

interface MobileFilterDrawerProps extends DashboardFilterMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReturnFocus: () => void;
  resultCount: number;
}

export function MobileFilterDrawer({
  open,
  onOpenChange,
  onReturnFocus,
  resultCount,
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
    <WorkshopBottomDrawer autoFocus open={open} onOpenChange={onOpenChange}>
      <WorkshopBottomDrawerContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturnFocus();
        }}
      >
        <WorkshopOverlayHeader>
          <WorkshopDrawerTitle>{t('filtersAndSorting2')}</WorkshopDrawerTitle>
          <WorkshopDrawerDescription>{t('dashboardfiltermenu.refineWorks')}</WorkshopDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody className="c-dashboard-filter-sheet__body">
          <fieldset className="c-dashboard-filter-sheet__section">
            <legend className="c-dashboard-filter-sheet__label">
              <Layers3 aria-hidden="true" />
              {t('dashboardfiltermenu.packageType')}
            </legend>
            <div className="c-segmented c-segmented--fill">
              {(['all', 'mod', 'dlc'] as const).map((value) => (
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
          </fieldset>
          <div className="c-dashboard-filter-sheet__section">
            <label className="c-dashboard-filter-sheet__label" htmlFor={statusId}>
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
                  {DASHBOARD_STAGE_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>{getDashboardStageCopy(locale)[value]}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <fieldset className="c-dashboard-filter-sheet__section">
            <legend className="c-dashboard-filter-sheet__label">
              <ArrowDownWideNarrow aria-hidden="true" />
              {t('dashboardfiltermenu.sortBy')}
            </legend>
            <div className="c-segmented c-segmented--fill">
              {(['updated', 'name'] as const).map((value) => (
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
          </fieldset>
        </WorkshopOverlayBody>
        <WorkshopOverlayFooter className="c-dashboard-filter-sheet__footer">
          <Button type="button" variant="outline" disabled={stage === 'all' && type === 'all'} onClick={onClearFilters}>
            <RotateCcw aria-hidden="true" />
            {t('dashboardfiltermenu.resetConditions')}
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            <span aria-live="polite">{t('dashboardfiltermenu.showWorks', { count: resultCount })}</span>
          </Button>
        </WorkshopOverlayFooter>
      </WorkshopBottomDrawerContent>
    </WorkshopBottomDrawer>
  );
}
