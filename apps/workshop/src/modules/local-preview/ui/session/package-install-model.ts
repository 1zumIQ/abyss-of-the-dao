import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { packageInstallMessages } from '@/modules/local-preview/ui/session/package-install-messages';

// Pure presentation model for the consumer install actions. The directory
// card and the exact-release actions both derive their copy and intents here
// so the whole surface shares one installation vocabulary.

import type {
  WorkshopPreviewPackageIntent,
} from './WorkshopPreviewProvider';
import type {
  WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  availablePackageUpdateVersion,
} from '@/modules/local-preview/ui/view-model/package-update';

export type ConsumerPackageSelection = Omit<
  WorkshopPreviewPackageSelection,
  'unsupportedCard'
>;

export type PackageInstallActionIcon = 'pin' | 'pin-off' | 'update';

export type PackageInstallPrimaryAction = Readonly<{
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

export type PackageInstallViewModel = Readonly<{
  statusText: string;
  primary: PackageInstallPrimaryAction | null;
  secondary: readonly PackageInstallSecondaryAction[];
}>;

/** Whether the intent adds to the install plan and needs a supported card. */
export function packageInstallIntentNeedsSupportedCard(
  intent: WorkshopPreviewPackageIntent,
): boolean {
  return intent.operation === 'add-unlocked' || intent.operation === 'pin';
}

function versionLabel(version: string | null, locale: Locale): string {
  return `v${version ?? translate(packageInstallMessages, locale, 'unknown')}`;
}

export function describePackageInstallState(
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

/** A failed command replaces the primary action with retry, replaying its last intent instead of adding a separate retry button. */
export function primaryWithRetry(
  model: PackageInstallViewModel,
  lastIntent: WorkshopPreviewPackageIntent | null,
  commandStatus: 'idle' | 'pending' | 'failed',
  locale: Locale = DEFAULT_LOCALE,
): PackageInstallPrimaryAction | null {
  if (commandStatus === 'failed' && lastIntent !== null) {
    return Object.freeze({
      label: translate(packageInstallMessages, locale, 'retry'),
      icon: null,
      intent: lastIntent,
      disabled: false,
    });
  }
  return model.primary;
}

function packageIntentKey(
  intent: WorkshopPreviewPackageIntent,
): string {
  return intent.operation === 'pin'
    ? `pin:${intent.version}`
    : intent.operation;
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
    || packageIntentKey(natural.intent) === packageIntentKey(retryIntent)
  ) return [];
  return [{
    label: natural.label,
    icon: natural.icon,
    intent: natural.intent,
    tone: 'ghost',
  }];
}

export function presentDirectoryPackageInstall(
  selection: ConsumerPackageSelection,
  latestAvailableVersion: string | null = null,
  locale: Locale = DEFAULT_LOCALE,
): PackageInstallViewModel {
  const updateVersion = availablePackageUpdateVersion({
    actualVersion: selection.actualVersion,
    proposedVersion: selection.proposedVersion,
    latestAvailableVersion,
  });
  const statusText = [
    describePackageInstallState(selection, locale),
    ...(updateVersion ? [translate(packageInstallMessages, locale, 'update_available_vvalue', { value1: updateVersion })] : []),
  ].join(locale === 'zh' ? '，' : ', ');
  const removed = selection.actual && !selection.proposed;
  let primary: PackageInstallPrimaryAction;
  if (removed) {
    primary = {
      label: translate(packageInstallMessages, locale, 'undo_uninstall'),
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      disabled: false,
    };
  } else if (updateVersion !== null) {
    primary = {
      label: translate(packageInstallMessages, locale, 'update'),
      icon: 'update',
      intent: Object.freeze({ operation: 'pin' as const, version: updateVersion }),
      disabled: false,
    };
  } else if (selection.hardPinned) {
    primary = {
      label: translate(packageInstallMessages, locale, 'unpin'),
      icon: 'pin-off',
      intent: Object.freeze(
        selection.actual
          ? { operation: 'clear' as const }
          : { operation: 'add-unlocked' as const },
      ),
      disabled: false,
    };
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
    availability: 'available' | 'yanked';
  }>,
  locale: Locale = DEFAULT_LOCALE,
): PackageInstallViewModel {
  const statusText = describePackageInstallState(selection, locale);
  const selected = selection.proposed && selection.proposedVersion === context.version;
  const installed = selection.actual && selection.actualVersion === context.version;
  const removing = selection.intent?.operation === 'remove';
  const retainingInstalledRelease = removing && installed && !selection.proposed;

  let primary: PackageInstallPrimaryAction | null = retainingInstalledRelease
    ? {
      label: translate(packageInstallMessages, locale, 'undo_uninstall'),
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      disabled: false,
    }
    : null;
  if (!retainingInstalledRelease && context.availability === 'available') {
    if (selection.hardPinned && selected) {
      primary = {
        label: translate(packageInstallMessages, locale, 'unpin'),
        icon: 'pin-off',
        intent: Object.freeze(
          selection.actual
            ? { operation: 'clear' as const }
            : { operation: 'add-unlocked' as const },
        ),
        disabled: false,
      };
    } else if (selected) {
      primary = {
        label: installed
          ? translate(packageInstallMessages, locale, 'installed_value', { value1: versionLabel(context.version, locale) })
          : translate(packageInstallMessages, locale, 'will_install_value', { value1: versionLabel(context.version, locale) }),
        icon: null,
        intent: null,
        disabled: true,
      };
    } else {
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
