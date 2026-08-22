'use client';

import type { ConsumerRegistryActionSlots } from '@/modules/registry/ui/ConsumerRegistryActionSlots';

import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from './WorkshopPreviewPackageIntentActions';

export const WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS = Object.freeze({
  DirectoryPackageAction: DirectoryPackageIntentAction,
  DirectoryPackageStatus: DirectoryPackageIntentStatus,
  ExactReleaseAction: ExactReleaseIntentActions,
  RegistryStatus: PackageIntentRegistryStatus,
  UnavailablePackageAction: UnavailablePackageIntentActions,
}) satisfies ConsumerRegistryActionSlots;
