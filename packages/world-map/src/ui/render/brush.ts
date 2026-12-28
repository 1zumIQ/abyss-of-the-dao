import type { Point } from '@daoyuan/world-map/atlas';
import type { Device } from './device';
import { QUAD } from './meshes';
import { lengthOf } from './pipelines';

export type Stroke = (from: Point, to: Point, root: number, tip: number, ink: number, opacity?: number, bend?: number, wet?: number) => void;

/** A single draw of pressure strokes. Positions are relative to the scene, widths and bends to the figure. */
export function createBrush(device: Pick<Device, 'mesh'>, capacity: number) {
  const mesh = device.mesh({ row: 'corner', data: QUAD }, { row: 'brush' });
  const marks = new Float32Array(capacity * lengthOf('brush'));
  let end = 0;
  let size = 1;
  let amount = 1;
  const stroke: Stroke = ([x, y], [u, v], root, tip, ink, opacity = 1, bend = 0, wet = 0) => {
    marks[end++] = x;
    marks[end++] = y;
    marks[end++] = u;
    marks[end++] = v;
    marks[end++] = root * size;
    marks[end++] = tip * size;
    marks[end++] = bend * size;
    marks[end++] = wet;
    marks[end++] = (ink >> 16) / 255;
    marks[end++] = ((ink >> 8) & 255) / 255;
    marks[end++] = (ink & 255) / 255;
    marks[end++] = opacity * amount;
  };

  return {
    scaled(by: number, show = 1) { size = by; amount = show; return stroke; },
    take() {
      const stream = marks.subarray(0, end);
      end = 0;
      return { mesh, stream };
    },
  };
}
