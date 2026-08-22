// Pure presentation model for the consumer install actions. The directory
// card and the exact-release actions both derive their copy and intents here
// so the whole surface shares one installation vocabulary.

import type {
  WorkshopPreviewPackageIntent,
  WorkshopPreviewPackageSelection,
} from './WorkshopPreviewProvider';

export type ConsumerPackageSelection = Omit<
  WorkshopPreviewPackageSelection,
  'unsupportedCard'
>;

export type PackageInstallPrimaryAction = Readonly<{
  label: string;
  /** null marks a display-only primary that only shows the current state. */
  intent: WorkshopPreviewPackageIntent | null;
  disabled: boolean;
}>;

export type PackageInstallSecondaryAction = Readonly<{
  label: string;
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

function versionLabel(version: string | null): string {
  return `v${version ?? '未知'}`;
}

export function describePackageInstallState(
  selection: ConsumerPackageSelection,
): string {
  if (!selection.actual) {
    if (!selection.proposed) return '未安装';
    if (selection.proposedVersion !== null) {
      return `将安装 ${versionLabel(selection.proposedVersion)}`;
    }
    return selection.intent?.operation === 'add-unlocked'
      ? '将安装（自动选择版本）'
      : '将安装，版本待确认';
  }
  const actual = `已安装 ${versionLabel(selection.actualVersion)}`;
  if (!selection.proposed) return `${actual}，将卸载`;
  if (
    selection.proposedVersion !== null
    && selection.proposedVersion !== selection.actualVersion
  ) {
    return `${actual}，将切换到 ${versionLabel(selection.proposedVersion)}`;
  }
  return actual;
}

/** Status text for a package that is planned but not installed yet. */
function pendingInstallLabel(selection: ConsumerPackageSelection): string {
  return describePackageInstallState({
    ...selection,
    actual: false,
    actualVersion: null,
  });
}

export function presentDirectoryPackageInstall(
  selection: ConsumerPackageSelection,
): PackageInstallViewModel {
  const statusText = describePackageInstallState(selection);
  const removed = selection.actual && !selection.proposed;
  let primary: PackageInstallPrimaryAction;
  if (removed) {
    primary = {
      label: '撤销卸载',
      intent: Object.freeze({ operation: 'clear' as const }),
      disabled: false,
    };
  } else if (selection.hardPinned) {
    primary = {
      label: '解除锁定',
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
        ? `已安装 ${versionLabel(selection.actualVersion)}`
        : pendingInstallLabel(selection),
      intent: null,
      disabled: true,
    };
  } else {
    primary = {
      label: '安装',
      intent: Object.freeze({ operation: 'add-unlocked' as const }),
      disabled: false,
    };
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (
    !selection.actual
    && (
      selection.intent?.operation === 'add-unlocked'
      || selection.intent?.operation === 'pin'
    )
  ) {
    secondary.push({
      label: '取消安装',
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  } else if (selection.actual && selection.proposed) {
    secondary.push({
      label: '卸载',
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
): PackageInstallViewModel {
  const statusText = describePackageInstallState(selection);
  const selected = selection.proposed && selection.proposedVersion === context.version;
  const installed = selection.actual && selection.actualVersion === context.version;
  const removing = selection.intent?.operation === 'remove';

  let primary: PackageInstallPrimaryAction | null = null;
  if (context.availability === 'available') {
    if (selection.hardPinned && selected) {
      primary = {
        label: '解除锁定',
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
          ? `已安装 ${versionLabel(context.version)}`
          : `将安装 ${versionLabel(context.version)}`,
        intent: null,
        disabled: true,
      };
    } else {
      primary = {
        label: selection.actual || selection.proposed
          ? `切换到 ${versionLabel(context.version)}`
          : `安装 ${versionLabel(context.version)}`,
        intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
        disabled: false,
      };
    }
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (context.availability === 'available' && selected && !selection.hardPinned) {
    secondary.push({
      label: '锁定此版本',
      intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
      tone: 'outline',
    });
  }
  if (selection.actual) {
    secondary.push({
      label: removing ? '撤销卸载' : '卸载',
      intent: Object.freeze(removing
        ? { operation: 'clear' as const }
        : { operation: 'remove' as const }),
      tone: 'ghost',
    });
  } else if (selection.proposed) {
    secondary.push({
      label: '取消安装',
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  }
  return Object.freeze({ statusText, primary, secondary: Object.freeze(secondary) });
}
