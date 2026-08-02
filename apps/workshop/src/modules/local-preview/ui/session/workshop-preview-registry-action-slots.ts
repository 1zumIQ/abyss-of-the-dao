'use client';

import type { ConsumerRegistryActionSlots } from '@/modules/registry/ui/ConsumerRegistryActionSlots';

import {
  DirectoryPackageIntentAction,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from './WorkshopPreviewPackageIntentActions';

export const WORKSHOP_PREVIEW_REGISTRY_ACTION_SLOTS = Object.freeze({
  DirectoryPackageAction: DirectoryPackageIntentAction,
  ExactReleaseAction: ExactReleaseIntentActions,
  RegistryStatus: PackageIntentRegistryStatus,
  UnavailablePackageAction: UnavailablePackageIntentActions,
}) satisfies ConsumerRegistryActionSlots;
