'use client';

import type { ComponentProps } from 'react';

import { ConsumerDirectoryPage } from '@/modules/registry/ui/client/ConsumerDirectoryPage';
import { ConsumerExactReleasePage } from '@/modules/registry/ui/client/ConsumerExactReleasePage';
import { ConsumerNotFoundRecovery } from '@/modules/registry/ui/client/ConsumerNotFoundRecovery';
import { ConsumerPackagePage } from '@/modules/registry/ui/client/ConsumerPackagePage';
import { ConsumerPublisherPage } from '@/modules/registry/ui/client/ConsumerPublisherPage';
import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';

import {
  DirectoryPackageIntentAction,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from './WorkshopPreviewPackageIntentActions';

const WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS = Object.freeze({
  DirectoryPackageAction: DirectoryPackageIntentAction,
  ExactReleaseAction: ExactReleaseIntentActions,
  RegistryStatus: PackageIntentRegistryStatus,
  UnavailablePackageAction: UnavailablePackageIntentActions,
}) satisfies ConsumerRegistryActionSlots;

type DirectoryPageProps = Omit<
  ComponentProps<typeof ConsumerDirectoryPage>,
  'actionSlots'
>;
type ExactReleasePageProps = Omit<
  ComponentProps<typeof ConsumerExactReleasePage>,
  'actionSlots'
>;
type NotFoundRecoveryProps = Omit<
  ComponentProps<typeof ConsumerNotFoundRecovery>,
  'actionSlots'
>;
type PackagePageProps = Omit<
  ComponentProps<typeof ConsumerPackagePage>,
  'actionSlots'
>;
type PublisherPageProps = Omit<
  ComponentProps<typeof ConsumerPublisherPage>,
  'actionSlots'
>;

export function WorkshopPreviewConsumerDirectoryPage(
  props: DirectoryPageProps,
) {
  return (
    <ConsumerDirectoryPage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}

export function WorkshopPreviewConsumerExactReleasePage(
  props: ExactReleasePageProps,
) {
  return (
    <ConsumerExactReleasePage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}

export function WorkshopPreviewConsumerNotFoundRecovery(
  props: NotFoundRecoveryProps,
) {
  return (
    <ConsumerNotFoundRecovery
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}

export function WorkshopPreviewConsumerPackagePage(
  props: PackagePageProps,
) {
  return (
    <ConsumerPackagePage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}

export function WorkshopPreviewConsumerPublisherPage(
  props: PublisherPageProps,
) {
  return (
    <ConsumerPublisherPage
      {...props}
      actionSlots={WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS}
    />
  );
}
