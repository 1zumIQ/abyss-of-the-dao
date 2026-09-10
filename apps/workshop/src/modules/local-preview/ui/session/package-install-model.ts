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

/** 状态行文案:命令进行中/失败时给出瞬态反馈,其余展示安装方案状态。 */
export function installStatusText(
  statusText: string,
  selection: Readonly<{ unsupportedCard?: boolean }>,
  commandStatus: 'idle' | 'pending' | 'failed',
): string {
  if (commandStatus === 'pending') return '正在更新安装方案…';
  if (commandStatus === 'failed') return '上次调整没有成功，可重试。';
  const note = selection.unsupportedCard
    ? '当前角色卡版本暂不支持安装扩展'
    : null;
  return [statusText, note].filter(Boolean).join(' · ');
}

/**
 * 命令状态机编排:失败后主按钮位变为「重试」,重放上一意图;
 * 不再提供独立的重试按钮。
 */
export function primaryWithRetry(
  model: PackageInstallViewModel,
  lastIntent: WorkshopPreviewPackageIntent | null,
  commandStatus: 'idle' | 'pending' | 'failed',
): PackageInstallPrimaryAction | null {
  if (commandStatus === 'failed' && lastIntent !== null) {
    return Object.freeze({
      label: '重试',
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
 * 「重试」占据主按钮位时,若失败前的自然主操作是另一个意图
 * (例如改用自动选版安装),以次操作形式保留直达入口。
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
): PackageInstallViewModel {
  const updateVersion = availablePackageUpdateVersion({
    actualVersion: selection.actualVersion,
    proposedVersion: selection.proposedVersion,
    latestAvailableVersion,
  });
  const statusText = [
    describePackageInstallState(selection),
    ...(updateVersion ? [`可更新至 v${updateVersion}`] : []),
  ].join('，');
  const removed = selection.actual && !selection.proposed;
  let primary: PackageInstallPrimaryAction;
  if (removed) {
    primary = {
      label: '撤销卸载',
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      disabled: false,
    };
  } else if (updateVersion !== null) {
    primary = {
      label: `更新至 v${updateVersion}`,
      icon: 'update',
      intent: Object.freeze({ operation: 'pin' as const, version: updateVersion }),
      disabled: false,
    };
  } else if (selection.hardPinned) {
    primary = {
      label: '取消固定',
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
        ? '已安装'
        : selection.proposedVersion !== null
          ? versionLabel(selection.proposedVersion)
          : pendingInstallLabel(selection),
      icon: null,
      intent: null,
      disabled: true,
    };
  } else {
    primary = {
      label: '安装',
      icon: null,
      intent: Object.freeze({ operation: 'add-unlocked' as const }),
      disabled: false,
    };
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (updateVersion !== null && selection.hardPinned) {
    secondary.push({
      label: '取消固定',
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
      label: '取消',
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  } else if (selection.actual && selection.proposed) {
    secondary.push({
      label: '卸载',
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
): PackageInstallViewModel {
  const statusText = describePackageInstallState(selection);
  const selected = selection.proposed && selection.proposedVersion === context.version;
  const installed = selection.actual && selection.actualVersion === context.version;
  const removing = selection.intent?.operation === 'remove';
  const retainingInstalledRelease = removing && installed && !selection.proposed;

  let primary: PackageInstallPrimaryAction | null = retainingInstalledRelease
    ? {
      label: '撤销卸载',
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      disabled: false,
    }
    : null;
  if (!retainingInstalledRelease && context.availability === 'available') {
    if (selection.hardPinned && selected) {
      primary = {
        label: '取消固定',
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
          ? `已安装 ${versionLabel(context.version)}`
          : `将安装 ${versionLabel(context.version)}`,
        icon: null,
        intent: null,
        disabled: true,
      };
    } else {
      primary = {
        label: selection.actual || selection.proposed
          ? `切换到 ${versionLabel(context.version)}`
          : `安装 ${versionLabel(context.version)}`,
        icon: null,
        intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
        disabled: false,
      };
    }
  }

  const secondary: PackageInstallSecondaryAction[] = [];
  if (context.availability === 'available' && selected && !selection.hardPinned) {
    secondary.push({
      label: '固定此版本',
      icon: 'pin',
      intent: Object.freeze({ operation: 'pin' as const, version: context.version }),
      tone: 'outline',
    });
  }
  if (selection.actual && !retainingInstalledRelease) {
    secondary.push({
      label: removing ? '撤销卸载' : '卸载',
      icon: null,
      intent: Object.freeze(removing
        ? { operation: 'clear' as const }
        : { operation: 'remove' as const }),
      tone: 'ghost',
    });
  } else if (selection.proposed) {
    secondary.push({
      label: '取消安装',
      icon: null,
      intent: Object.freeze({ operation: 'clear' as const }),
      tone: 'ghost',
    });
  }
  return Object.freeze({ statusText, primary, secondary: Object.freeze(secondary) });
}
