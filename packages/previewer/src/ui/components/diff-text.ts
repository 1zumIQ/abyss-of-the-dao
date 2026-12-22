import type { MessageParameters } from '@daoyuan/i18n/core';

import type { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import type { LocalPreviewUnifiedNodeDiffItemV1 } from '@daoyuan/previewer/view-model';

type MessageTranslator = (key: keyof typeof localPreviewWorkspaceMessages.en, params?: MessageParameters) => string;

/** An installation, removal or version change in words. */
export function versionTransition(item: LocalPreviewUnifiedNodeDiffItemV1, t: MessageTranslator): string {
  if (item.groupId === 'removed') {
    return item.beforeVersion === null
      ? t("diff.status.uninstall")
      : t("diff.status.uninstallVersion", { version: item.beforeVersion });
  }
  if (item.beforeVersion === null && item.afterVersion === null) return t("version_unconfirmed");
  if (item.beforeVersion === null) return `${t("not_installed")} → v${item.afterVersion}`;
  if (item.afterVersion === null) return `v${item.beforeVersion} → ${t("remove")}`;
  return `v${item.beforeVersion} → v${item.afterVersion}`;
}
