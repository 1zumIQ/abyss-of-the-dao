import type { RegistryReleaseAvailability } from '@daoyuan/domain/registry/snapshot';
import { samePackageIntent } from '@daoyuan/previewer/domain/package-intent';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { packageInstallMessages } from './package-install-messages';
import type { WorkshopPreviewPackageIntentCommandState } from './WorkshopPreviewContexts';

// Pure presentation model for the consumer install actions. The directory
// card and the exact-release actions both derive their copy and intents here
// so the whole surface shares one installation vocabulary.

import type {
  WorkshopPreviewPackageIntent,
} from './WorkshopPreviewSession';
import type {
  WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  availablePackageUpdateVersion,
} from '@daoyuan/previewer/view-model/package-update';

export type ConsumerPackageSelection = Omit<
  WorkshopPreviewPackageSelection,
  'unsupportedCard'
>;

export type PackageInstallActionIcon = 'pin' | 'pin-off' | 'update';

type PackageInstallPrimaryAction = Readonly<{
  label: string;
  icon: PackageInstallActionIcon | null;
  /** null marks a display-only primary that only shows the current state. */
  intent: WorkshopPreviewPackageIntent | null;
  disabled: boolean;
}>;

export type PackageInstallSecondaryAction = Readonly<{
  label: string;
  icon: PackageInstallActionIcon | null;
  intent: WorkshopPreviewPackageIntent;
  tone: 'outline' | 'ghost';
}>;

type PackageInstallViewModel = Readonly<{
  statusText: string;
  primary: PackageInstallPrimaryAction | null;
  secondary: readonly PackageInstallSecondaryAction[];
}>;

/** Whether the intent adds to the install plan and needs a supported card. */
function packageInstallIntentNeedsSupportedCard(
  intent: WorkshopPreviewPackageIntent,
): boolean {
  return intent.operation === 'add-unlocked' || intent.operation === 'pin';
}

function versionLabel(version: string | null, locale: Locale): string {
  return `v${version ?? translate(packageInstallMessages, locale, 'unknown')}`;
}

function describePackageInstallState(
  selection: ConsumerPackageSelection,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (!selection.actual) {
    if (!selection.proposed) return translate(packageInstallMessages, locale, 'not_installed');
    if (selection.proposedVersion !== null) {
      return translate(packageInstallMessages, locale, 'will_install_value', { value1: versionLabel(selection.proposedVersion, locale) });
    }
    return selection.intent?.operation === 'add-unlocked'
      ? translate(packageInstallMessages, locale, 'will_install_version_selected_automatically')
      : translate(packageInstallMessages, locale, 'will_install_version_unconfirmed');
  }
  const actual = translate(packageInstallMessages, locale, 'installed_value', { value1: versionLabel(selection.actualVersion, locale) });
  if (!selection.proposed) return translate(packageInstallMessages, locale, 'value_will_uninstall', { value1: actual });
  if (
    selection.proposedVersion !== null
    && selection.proposedVersion !== selection.actualVersion
  ) {
    return translate(packageInstallMessages, locale, 'value_will_switch_to_value', { value1: actual, value2: versionLabel(selection.proposedVersion, locale) });
  }
  return actual;
}

/** Status text for a package that is planned but not installed yet. */
function pendingInstallLabel(selection: ConsumerPackageSelection, locale: Locale): string {
  return describePackageInstallState({
    ...selection,
    actual: false,
    actualVersion: null,
  }, locale);
}

/** The status row retains plan and failure feedback; actions carry pending feedback. */
export function installStatusText(
  statusText: string,
  selection: Readonly<{ unsupportedCard?: boolean }>,
  commandStatus: 'idle' | 'pending' | 'failed',
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (commandStatus === 'failed') return translate(packageInstallMessages, locale, 'the_last_adjustment_failed_retry_it');
  const note = selection.unsupportedCard
    ? translate(packageInstallMessages, locale, 'this_character_card_version_does_not_support_installing_extensions')
    : null;
  return [statusText, note].filter(Boolean).join(' · ');
}

/** Both surfaces retry the failed intent and keep removal available on unsupported cards. */
export function packageInstallControls(
  model: PackageInstallViewModel,
  state: WorkshopPreviewPackageIntentCommandState,
  interactive: boolean,
  unsupportedCard: boolean,
  locale: Locale,
) {
  const pending = state.status === 'pending';
  const disabled = !interactive || pending;
  const intentDisabled = (intent: WorkshopPreviewPackageIntent) => (
    disabled || (unsupportedCard && packageInstallIntentNeedsSupportedCard(intent))
  );
  const primary = state.status === 'failed' && state.lastIntent
    ? {
        label: translate(packageInstallMessages, locale, 'retry'),
        icon: null,
        intent: state.lastIntent,
        disabled: false,
      }
    : model.primary;
  return {
    pending, disabled, intentDisabled, primary,
    candidateDisabled: disabled || unsupportedCard,
    primaryDisabled: !primary?.intent || primary.disabled || intentDisabled(primary.intent),
  };
}

function unpin(selection: ConsumerPackageSelection, locale: Locale): PackageInstallPrimaryAction {
  return {
    label: translate(packageInstallMessages, locale, 'unpin'),
    icon: 'pin-off',
    intent: selection.actual ? { operation: 'clear' } : { operation: 'add-unlocked' },
    disabled: false,
  };
}

function undoUninstall(locale: Locale): PackageInstallPrimaryAction {
  return {
    label: translate(packageInstallMessages, locale, 'undo_uninstall'),
    icon: null,
    intent: { operation: 'clear' },
    disabled: false,
  };
}

/**
 * If retry replaces a different natural primary intent, retain that intent as a secondary action, such as
 * automatic version selection.
 */
export function retryAlternates(
  model: PackageInstallViewModel,
  retryIntent: WorkshopPreviewPackageIntent | null,
): readonly PackageInstallSecondaryAction[] {
  const natural = model.primary;
  if (
    retryIntent === null
    || natural === null
    || natural.intent === null
    || samePackageIntent(natural.intent, retryIntent)
  ) return [];
  return [{
    label: natural.label,
    icon: natural.icon,
    intent: natural.intent,
    tone: 'ghost',
  }];
}

/** An unavailable version offers only removing the installed package, or undoing that. */
export function presentUnavailablePackageInstall(
  selection: ConsumerPackageSelection,
  locale: Locale,
): PackageInstallViewModel {
  const uninstall: PackageInstallPrimaryAction = selection.intent?.operation === 'remove'
    ? undoUninstall(locale)
    : { label: translate(packageInstallMessages, locale, 'uninstall'), icon: null, intent: { operation: 'remove' }, disabled: false };
  return {
    statusText: describePackageInstallState(selection, locale),
    primary: selection.actual ? uninstall : null,
    secondary: [],
  };
}

export function directoryUpdateVersion(selection: ConsumerPackageSelection, latestAvailableVersion: string | null) {
  return selection.availableUpdateVersion === undefined
    ? availablePackageUpdateVersion({ ...selection, latestAvailableVersion })
    : selection.availableUpdateVersion;
}

export function presentDirectoryPackageInstall(
  selection: ConsumerPackageSelection,
  latestAvailableVersion: string | null = null,
  locale: Locale = DEFAULT_LOCALE,
): PackageInstallViewModel {
  const updateVersion = directoryUpdateVersion(selection, latestAvailableVersion);
  const statusText = [
    describePackageInstallState(selection, locale),
    ...(updateVersion ? [translate(packageInstallMessages, locale, 'update_available_vvalue', { value1: updateVersion })] : []),
  ].join(locale === 'zh' ? '，' : ', ');
  const removed = selection.actual && !selection.proposed;
  let primary: PackageInstallPrimaryAction;
  if (removed) {
    primary = undoUninstall(locale);
  } else if (updateVersion !== null) {
    primary = {
      label: translate(packageInstallMessages, locale, 'update'),
      icon: 'update',
      intent: Object.freeze({ operation: 'pin' as const, version: updateVersion }),
      disabled: false,
    };
  } else if (selection.hardPinned) {
    primary = unpin(selection, locale);
  } else if (selection.actual || selection.proposed) {
    primary = {
      label: selection.actual
        ? translate(packageInstallMessages, locale, 'installed')
        : selection.proposedVersion !== null
          ? versionLabel(selection.proposedVersion, locale)
          : pendingInstallLabel(selection, locale),
      icon: null,
      intent: null,
      disabled: true,
    };
  } else {
    primary = {
      label: translate(packageInstallMessages, locale, 'install'),
      icon: null,
      intent: Object.freeze({ operation: 'add-unlocked' as const }),
      disabled: false,
    };
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (updateVersion !== null && selection.hardPinned) {
    secondary.push({
      label: translate(packageInstallMessages, locale, 'unpin'),
      icon: 'pin-off',
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  }
  if (
    !selection.actual
    && (
      selection.intent?.operation === 'add-unlocked'
      || selection.intent?.operation === 'pin'
    )
  ) {
    secondary.push({
      label: translate(packageInstallMessages, locale, 'cancel'),
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  } else if (selection.actual && selection.proposed) {
    secondary.push({
      label: translate(packageInstallMessages, locale, 'uninstall'),
      icon: null,
      intent: Object.freeze({ operation: 'remove' as const }),
      tone: 'ghost',
    });
  }
  return Object.freeze({ statusText, primary, secondary: Object.freeze(secondary) });
}

export function presentReleasePackageInstall(
  selection: ConsumerPackageSelection,
  context: Readonly<{
    version: string;
    availability: RegistryReleaseAvailability;
    latest?: boolean;
  }>,
  locale: Locale = DEFAULT_LOCALE,
): PackageInstallViewModel {
  const statusText = describePackageInstallState(selection, locale);
  // The package landing page follows the graph. An exact-version page keeps its explicit pin.
  const update = context.latest && selection.actual && selection.proposedVersion === selection.actualVersion
    ? selection.availableUpdateVersion : undefined;
  const selected = selection.proposed && selection.proposedVersion === context.version;
  const installed = selection.actual && selection.actualVersion === context.version;
  const removing = selection.intent?.operation === 'remove';
  const retainingInstalledRelease = removing && installed && !selection.proposed;

  let primary: PackageInstallPrimaryAction | null = retainingInstalledRelease ? undoUninstall(locale) : null;
  if (!retainingInstalledRelease && context.availability === 'available') {
    if (update) {
      primary = {
        label: translate(packageInstallMessages, locale, 'update_to_version', { version: update }),
        icon: 'update', intent: { operation: 'pin', version: update }, disabled: false,
      };
    } else if (selection.hardPinned && selected) {
      primary = unpin(selection, locale);
    } else if (selected) {
      primary = {
        label: installed
          ? translate(packageInstallMessages, locale, 'installed_value', { value1: versionLabel(context.version, locale) })
          : translate(packageInstallMessages, locale, 'will_install_value', { value1: versionLabel(context.version, locale) }),
        icon: null,
        intent: null,
        disabled: true,
      };
    } else if (update !== null) {
      primary = {
        label: selection.actual || selection.proposed
          ? translate(packageInstallMessages, locale, 'switch_version')
          : translate(packageInstallMessages, locale, 'install'),
        icon: null,
        intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
        disabled: false,
      };
    }
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (context.availability === 'available' && selected && !selection.hardPinned) {
    secondary.push({
      label: translate(packageInstallMessages, locale, 'pin_this_version'),
      icon: 'pin',
      intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
      tone: 'outline',
    });
  }
  if (selection.actual && !retainingInstalledRelease) {
    secondary.push({
      label: removing ? translate(packageInstallMessages, locale, 'undo_uninstall') : translate(packageInstallMessages, locale, 'uninstall'),
      icon: null,
      intent: Object.freeze(removing
        ? { operation: 'clear' as const }
        : { operation: 'remove' as const }),
      tone: 'ghost',
    });
  } else if (selection.proposed) {
    secondary.push({
      label: translate(packageInstallMessages, locale, 'cancel_installation'),
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  }
  return Object.freeze({ statusText, primary, secondary: Object.freeze(secondary) });
}
