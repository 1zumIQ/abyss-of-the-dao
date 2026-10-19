import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';


import type {
  LocalPreviewGraphNodeViewModelV1,
} from '@/modules/local-preview/ui/view-model';

type MessageTranslator = (key: keyof typeof localPreviewGraphMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewGraphMessages, DEFAULT_LOCALE, key, params);

export type LocalPreviewConflictNodeAction =
  | Readonly<{
    kind: 'deactivate-component';
    componentId: string;
  }>
  | Readonly<{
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
  if (
    node.attention !== 'conflict'
    || !node.membership.proposed
    || !node.canChangeMembership
  ) return null;

  if (node.kind === 'component') {
    return {
      kind: 'deactivate-component',
      componentId: node.ownerId,
    };
  }
  return node.membership.actual
    ? { kind: 'remove-package', packageId: node.ownerId }
    : { kind: 'cancel-package-install', packageId: node.ownerId };
}

export function localPreviewConflictNodeActionLabel(
  action: LocalPreviewConflictNodeAction,
  title: string,
  t: MessageTranslator = englishTranslation,
): string {
  if (action.kind === 'deactivate-component') return t("deactivate_value", { value1: title });
  if (action.kind === 'remove-package') return t("remove_value", { value1: title });
  return t("cancel_installation_of_value", { value1: title });
}
