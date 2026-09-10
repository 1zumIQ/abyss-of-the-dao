'use client';

import Link from 'next/link';

import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@/modules/registry/client';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

import { presentWorkshopRegistryFailure } from './registry-failure-presentation';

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
  const checking = props.checking ?? false;
  if (checking) {
    return (
      <section
        className="l-container c-empty c-pub-missing"
        role="status"
        aria-atomic="true"
        aria-live="polite"
      >
        <h1 className="c-empty__title">正在查找公开内容</h1>
        <p className="c-empty__description">正在查找这个内容。</p>
      </section>
    );
  }

  const unavailable = props.unavailable ?? false;
  const failure = presentWorkshopRegistryFailure(
    props.unavailable ? props.failureReason ?? null : null,
  );
  return (
    <section
      className="l-container c-empty c-pub-missing"
      role={unavailable ? 'alert' : undefined}
      aria-atomic={unavailable ? 'true' : undefined}
    >
      <h1 className="c-empty__title">
        {unavailable ? failure.title : '没有找到这个公开内容'}
      </h1>
      <p className="c-empty__description">
        {unavailable
          ? failure.description
          : '它可能尚未发布、已经撤回，或链接不完整。'}
      </p>
      {props.unavailable ? (
        <WorkshopFailureDetails
          failureId={props.failureId}
          code="WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE"
          stage={props.failureReason}
        />
      ) : null}
      <div className="c-empty__action">
        {props.unavailable ? (
          <RefreshActionButton
            label="重新加载公开目录"
            onClick={props.onRetry}
            presentation="label"
            variant="default"
          />
        ) : null}
        <Link className="c-button c-button--outline" href="/workshop">
          返回公开目录
        </Link>
      </div>
    </section>
  );
}
