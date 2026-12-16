import type { LocalPreviewViewModelNodeLabelV1 } from '@daoyuan/previewer/view-model';

type NodeLabelTranslator = (
  key:
    | 'node.core'
    | `node.unrecognized.${Extract<LocalPreviewViewModelNodeLabelV1, { kind: 'unrecognized' }>['subject']}`,
) => string;

/** Preserve authored names and format the core and missing-name facts in the active UI locale. */
export function localPreviewNodeLabelText(
  label: LocalPreviewViewModelNodeLabelV1,
  t: NodeLabelTranslator,
): string {
  if (label.kind === 'named') return label.name;
  if (label.kind === 'core') return t('node.core');
  return t(`node.unrecognized.${label.subject}`);
}
