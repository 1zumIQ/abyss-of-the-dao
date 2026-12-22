import {
  createLocalPreviewInteractionReader,
  type LocalPreviewInteractionNodeV1,
} from '@daoyuan/previewer/view-model';

/** Every graph node's details in graph order, each read as the Worker reads one. */
export function readInteractionNodes(
  input: Parameters<typeof createLocalPreviewInteractionReader>[0],
): readonly LocalPreviewInteractionNodeV1[] {
  const read = createLocalPreviewInteractionReader(input);
  return input.graph.nodes.map(({ kind, ownerId }) => read(kind, ownerId)!);
}
