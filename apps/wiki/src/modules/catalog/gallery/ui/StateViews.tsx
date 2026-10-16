'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { PillButton } from '@/shared/ui/PillButton';
import { CircleAlert, RotateCcw, SearchX } from 'lucide-react';
import { CatalogResultsState } from '@/shared/ui/CatalogResultsState';

type GalleryResultsStateProps =
  | {
      state: 'error';
      recoverable: boolean;
      onRetry: () => void;
      onReload: () => void;
    }
  | {
      state: 'empty';
      onResetFilters?: () => void;
    };

export function GalleryResultsState(props: GalleryResultsStateProps) {
  const t = useTranslations(messages);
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
    <PillButton
      type="button"
      variant="outline"
      size="sm"
      onClick={props.recoverable ? props.onRetry : props.onReload}
    >
      {props.recoverable ? t('reload') : t('refreshPage')}
    </PillButton>
  ) : props.state === 'empty' && props.onResetFilters ? (
    <PillButton type="button" variant="outline" onClick={props.onResetFilters}>
      <RotateCcw data-icon="inline-start" />
      {t('clearFilters')}</PillButton>
  ) : null;

  return (
    <CatalogResultsState
      as="section"
      className={[
        'c-state-view c-state-view--empty',
        isError ? 'c-state-view--error' : '',
      ].filter(Boolean).join(' ')}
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

export function LoadingState() {
  const t = useTranslations(messages);
  return <div className="c-state-view">{t('loadingCharacterContent')}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTranslations(messages);
  return (
    <div className="c-state-view c-state-view--error">
      <p>{message}</p>
      <PillButton type="button" onClick={onRetry}>
        {t('retry')}</PillButton>
    </div>
  );
}
