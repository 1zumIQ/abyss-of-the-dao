import type {
  LocalPreviewGraphNodeViewModelV2,
} from '@/modules/local-preview/ui/view-model';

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
  node: LocalPreviewGraphNodeViewModelV2,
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
): string {
  if (action.kind === 'deactivate-component') return `停用 ${title}`;
  if (action.kind === 'remove-package') return `移除 ${title}`;
  return `取消安装 ${title}`;
}
