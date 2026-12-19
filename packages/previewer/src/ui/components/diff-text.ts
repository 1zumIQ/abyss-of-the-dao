import type { MessageParameters } from '@daoyuan/i18n/core';

import type { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import type { LocalPreviewUnifiedNodeDiffItemV1 } from '@daoyuan/previewer/view-model';

/* An adjustment in words: its version change and what happens to the item. */

type MessageTranslator = (key: keyof typeof localPreviewWorkspaceMessages.en, params?: MessageParameters) => string;

export function versionTransition(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  if (item.beforeVersion === null && item.afterVersion === null) return t("version_unconfirmed");
  if (item.beforeVersion === null) return `${t("not_installed")} → v${item.afterVersion}`;
  if (item.afterVersion === null) return `v${item.beforeVersion} → ${t("remove")}`;
  return `v${item.beforeVersion} → v${item.afterVersion}`;
}

function runtimeStatusLabel(
  value: LocalPreviewUnifiedNodeDiffItemV1['afterRuntimeStatus'],
  t: MessageTranslator,
): string {
  if (value === 'enabled') return t("enabled_109");
  if (value === 'mixed') return t("partly_enabled");
  if (value === 'disabled') return t("all_disabled");
  if (value === 'unknown') return t("unconfirmed");
  return t("not_installed");
}

export function nodeStatusText(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  const { status } = item;
  switch (status.kind) {
    case 'added': {
      const action = t("diff.status.installationPrepared");
      return item.afterVersion
        ? t("diff.status.addedVersion", { action, version: item.afterVersion })
        : action;
    }
    case 'removed':
      return item.beforeVersion
        ? t("diff.status.uninstallVersion", { version: item.beforeVersion })
        : t("diff.status.uninstall");
    case 'version-changed':
      return t("diff.status.versionChanged", {
        before: item.beforeVersion ?? t("diff.unknown"),
        after: item.afterVersion ?? t("diff.unknown"),
      });
    case 'runtime-changed':
      return t("diff.status.runtimeChanged", {
        before: runtimeStatusLabel(item.beforeRuntimeStatus, t),
        after: runtimeStatusLabel(item.afterRuntimeStatus, t),
      });
    case 'ownership-changed':
      return t(item.afterInstallationOwnership === 'manual'
        ? "diff.status.manual"
        : "diff.status.automatic");
    case 'entries-adjusted':
      return t("diff.status.entriesAdjusted");
  }
}
