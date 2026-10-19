import type { LocalPreviewViewModelNodeLabelV1 } from '@/modules/local-preview/ui/view-model';

type NodeLabelTranslator = (
  key: `node.unrecognized.${Extract<LocalPreviewViewModelNodeLabelV1, { kind: 'unrecognized' }>['subject']}`,
) => string;

/** Preserve authored names and format missing-name facts in the active UI locale. */
export function localPreviewNodeLabelText(
  label: LocalPreviewViewModelNodeLabelV1,
  t: NodeLabelTranslator,
): string {
  return label.kind === 'named' ? label.name : t(`node.unrecognized.${label.subject}`);
}
