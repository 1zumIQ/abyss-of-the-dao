import { BaseEdge, type EdgeProps } from '@xyflow/react';

import type {
  DependencyGraphFlowEdge,
  DependencyGraphPoint,
} from './dependency-graph-layout';
import styles from './dependency-graph.module.css';

export function dependencyGraphEdgePath(
  points: readonly DependencyGraphPoint[],
): string {
  return points
    .map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`)
    .join(' ');
}

/** Point halfway along the polyline for the attention marker. */
export function dependencyGraphEdgeMidpoint(
  points: readonly DependencyGraphPoint[],
): DependencyGraphPoint {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };
  const segments: number[] = [];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(
      points[index]!.x - points[index - 1]!.x,
      points[index]!.y - points[index - 1]!.y,
    );
    segments.push(length);
    total += length;
  }
  let remaining = total / 2;
  for (let index = 0; index < segments.length; index += 1) {
    const length = segments[index]!;
    if (remaining <= length && length > 0) {
      const ratio = remaining / length;
      const start = points[index]!;
      const end = points[index + 1]!;
      return {
        x: start.x + (end.x - start.x) * ratio,
        y: start.y + (end.y - start.y) * ratio,
      };
    }
    remaining -= length;
  }
  return points[points.length - 1]!;
}

/**
 * Orthogonal edges have no permanent text. Solid dependencies, dashed conflicts, colors, and midpoint markers
 * convey state; hover and the selected inspector provide details on demand.
 */
export function DependencyGraphEdge({
  id,
  data,
  selected,
  markerEnd,
  interactionWidth,
  sourceX,
  sourceY,
  targetX,
  targetY,
}: EdgeProps<DependencyGraphFlowEdge>) {
  if (!data) return null;
  const { viewModel, highlighted, dimmed, points } = data;
  const resolvedPoints = points.length >= 2
    ? points
    : [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }];
  const midpoint = dependencyGraphEdgeMidpoint(resolvedPoints);
  return (
    <>
      <BaseEdge
        className={styles.dependencyGraphEdge}
        data-attention={viewModel.attention}
        data-change={viewModel.change}
        data-dimmed={dimmed || undefined}
        data-highlighted={highlighted || undefined}
        data-kind={viewModel.kind}
        data-selected={selected || undefined}
        id={id}
        interactionWidth={interactionWidth}
        markerEnd={markerEnd}
        path={dependencyGraphEdgePath(resolvedPoints)}
      />
      {viewModel.attention === 'none' ? null : (
        <circle
          aria-hidden
          className={styles.dependencyGraphEdge__marker}
          cx={midpoint.x}
          cy={midpoint.y}
          data-attention={viewModel.attention}
          data-dimmed={dimmed || undefined}
          r={3.5}
        />
      )}
    </>
  );
}
