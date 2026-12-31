'use client';

import { useMemo, type ReactNode } from 'react';
import { useLocale } from '@daoyuan/i18n/react';
import type { ConsumerRegistryActions, ConsumerRegistryStatusProps } from '@daoyuan/registry/action-slots';
import { ConsumerRegistryActionsContext } from '@daoyuan/registry/ui/client/ConsumerRegistryActionsContext';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';
import { usePackageInstallationState } from '@daoyuan/previewer/workshop/session/usePackageInstallationState';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  UnavailablePackageIntentActions,
} from '@daoyuan/previewer/workshop/session/PackageIntentActions';

import { PackageShareButton } from './PackageShareButton';
import { PackageWikiLink } from './PackageWikiLink';
import { useWikiEntryEmbed } from './use-wiki-package-publication';

function RegistryStatus({ failureReason, ...props }: ConsumerRegistryStatusProps) {
  const { locale } = useLocale();
  return <PackageIntentRegistryStatus
    {...props}
    failurePresentation={presentWorkshopRegistryFailure(failureReason, locale)}
  />;
}

const SLOTS = Object.freeze({
  DirectoryPackageAction: DirectoryPackageIntentAction,
  DirectoryPackageStatus: DirectoryPackageIntentStatus,
  ExactReleaseAction: ExactReleaseIntentActions,
  PackageLinks: PackageWikiLink,
  RegistryStatus,
  ShareAction: PackageShareButton,
  UnavailablePackageAction: UnavailablePackageIntentActions,
  useEntryWikiEmbed: useWikiEntryEmbed,
}) satisfies ConsumerRegistryActions['slots'];

/** Connects Previewer installation state and controls, sharing, and the Wiki link and entry embeds, to Registry's presentation slots. */
export function RegistryActionsProvider({ children }: Readonly<{ children: ReactNode }>) {
  const installation = usePackageInstallationState();
  const value = useMemo(() => ({ ...installation, slots: SLOTS }), [installation]);
  return <ConsumerRegistryActionsContext.Provider value={value}>
    {children}
  </ConsumerRegistryActionsContext.Provider>;
}
