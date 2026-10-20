'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';


import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import Link from 'next/link';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { CircleAlert, FileQuestion } from 'lucide-react';

import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@/modules/registry/client';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

import { presentWorkshopRegistryFailure } from './registry-failure-presentation';
import { DirectoryOrderSkeleton } from './directory/DirectoryOrderSkeleton';
import { INITIAL_VISIBLE_ITEMS } from './directory/grid-geometry';

type ConsumerMissingContentProps = Readonly<{
  checking?: boolean;
}> & (
  | Readonly<{
    unavailable: boolean;
    failureReason?: WorkshopRegistrySnapshotFailureReason | null;
    failureId?: string | null;
    onRetry(): void | Promise<void>;
  }>
  | Readonly<{
    unavailable?: false;
    onRetry?: never;
  }>
);

export function ConsumerMissingContent(props: ConsumerMissingContentProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const checking = props.checking ?? false;
  // A missing or unavailable directory is a settled failure state; checking keeps the site preloader up.
  useAppEntranceReadiness({ ready: false, failed: !checking });
  if (checking) {
    return (
      <div className="l-container c-directory-order">
        <DirectoryOrderSkeleton exiting={false} itemCount={INITIAL_VISIBLE_ITEMS} />
      </div>
    );
  }

  const unavailable = props.unavailable ?? false;
  const failure = presentWorkshopRegistryFailure(
    props.unavailable ? props.failureReason ?? null : null,
    locale,
  );
  return (
    <div
      className="l-container"
      role={unavailable ? 'alert' : undefined}
      aria-atomic={unavailable ? 'true' : undefined}
    >
      <StatePanel
        icon={unavailable ? <CircleAlert strokeWidth={1.5} /> : <FileQuestion strokeWidth={1.5} />}
        title={unavailable ? failure.title : t("public_content_not_found")}
        description={unavailable
          ? failure.description
          : t("it_may_be_unpublished_withdrawn_or_linked_incompletely")}
        action={(
          <>
            {props.unavailable ? (
              <RefreshActionButton
                label={t("reload_public_directory")}
                onClick={props.onRetry}
                presentation="label"
                variant="default"
              />
            ) : null}
            <Button asChild variant="outline">
              <Link href={publicPageRoute('/workshop')}>{t("back_to_public_directory")}</Link>
            </Button>
          </>
        )}
        details={props.unavailable ? (
          <WorkshopFailureDetails
            failureId={props.failureId}
            code="WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE"
            stage={props.failureReason}
          />
        ) : null}
      />
    </div>
  );
}
