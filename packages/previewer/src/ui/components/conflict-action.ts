import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';


import type {
  LocalPreviewGraphNodeViewModelV1,
} from '@daoyuan/previewer/view-model';

type MessageTranslator = (key: keyof typeof localPreviewGraphMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewGraphMessages, DEFAULT_LOCALE, key, params);

export type LocalPreviewConflictNodeAction = Readonly<{
  kind: 'remove-package' | 'cancel-package-install';
  packageId: string;
}>;

/**
 * Maps a Projection-owned membership capability to the one direct action that
 * can remove a proposed conflict endpoint. Runtime switches are intentionally
 * excluded because they do not change dependency-graph membership.
 */
export function localPreviewConflictNodeAction(
  node: LocalPreviewGraphNodeViewModelV1,
): LocalPreviewConflictNodeAction | null {
  // Only a package leaves a configuration; the core never does.
  if (
    node.kind !== 'package'
    || node.attention !== 'conflict'
    || !node.membership.proposed
    || !node.canChangeMembership
  ) return null;
  return node.membership.actual
    ? { kind: 'remove-package', packageId: node.ownerId }
    : { kind: 'cancel-package-install', packageId: node.ownerId };
}

export function localPreviewConflictNodeActionLabel(
  action: LocalPreviewConflictNodeAction,
  title: string,
  t: MessageTranslator = englishTranslation,
): string {
  if (action.kind === 'remove-package') return t("remove_value", { value1: title });
  return t("cancel_installation_of_value", { value1: title });
}
