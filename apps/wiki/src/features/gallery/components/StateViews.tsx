'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { CircleAlert, RotateCcw, SearchX } from 'lucide-react';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';

type GalleryResultsStateProps =
  | {
      state: 'error';
      recoverable: boolean;
      onRetry: () => void;
      onReload: () => void;
    }
  | {
      state: 'place-unavailable';
      onReload: () => void;
    }
  | {
      state: 'empty';
      onResetFilters?: () => void;
    };

export function GalleryResultsState(props: GalleryResultsStateProps) {
  const t = useTranslations(messages);
  if (props.state === 'place-unavailable') {
    return (
      <CatalogResultsState
        as="section"
        className="c-catalog-results-state--panel"
        role="alert"
        titleId="gallery-place-unavailable-title"
        title={t('placeFilterUnavailable')}
        description={t('placeFilterUnavailableHint')}
        icon={<CircleAlert />}
        action={<Button type="button" variant="outline" size="sm" onClick={props.onReload}>{t('refreshPage')}</Button>}
      />
    );
  }
  const isError = props.state === 'error';
  const titleId = isError
    ? 'gallery-search-error-title'
    : 'gallery-empty-title';
  const title = isError
    ? t('characterFullTextUnavailable')
    : t('noMatchingCharacters');
  const description = isError
    ? props.recoverable
      ? t('reloadCharacterSearch')
      : t('searchPageMismatch')
    : t('adjustSearchFilters');
  const icon = isError
    ? <CircleAlert />
    : <SearchX />;
  const action = isError ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={props.recoverable ? props.onRetry : props.onReload}
    >
      {props.recoverable ? t('reload') : t('refreshPage')}
    </Button>
  ) : props.state === 'empty' && props.onResetFilters ? (
    <Button type="button" variant="outline" onClick={props.onResetFilters}>
      <RotateCcw data-icon="inline-start" />
      {t('clearFilters')}</Button>
  ) : null;

  return (
    <CatalogResultsState
      as="section"
      className="c-catalog-results-state--panel"
      role={isError ? 'alert' : 'status'}
      ariaLive="polite"
      titleId={titleId}
      title={title}
      description={description}
      icon={icon}
      action={action}
    />
  );
}
