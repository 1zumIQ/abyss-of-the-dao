import type { Piece } from '../life/movement';
import { FINEST_LEVEL, scaleOf, tracing } from './scroll';

/** The low pine peak east of the last bridge of Shushan. All measurements start at the top left of its tile. */
const clearing: Piece['sheet'] = [76, 112, 512, 480];
const [, , width, height] = clearing;
export const PEAK = {
  column: 51, row: 65, pixels: scaleOf(FINEST_LEVEL),
  // West, top, width and height of the clearing, then each rectangle on the cutout sheet.
  clearing, valley: [0, 0, width, height], rock: [width, 0, width, height],
  bank: [0, height, 640, 352], wisp: [640, height, 384, 176],
  shade: [640, 656, 384, 160], leg: [0, 832, 96, 160],
  // Where the mountain pivots and where each short leg joins it, far pair first.
  root: [348, 412],
  hips: [[313, 382], [389, 376], [252, 385], [452, 374]],
  outline: [[157, 343], [206, 290], [283, 303], [323, 262], [326, 216], [389, 178],
    [430, 193], [464, 224], [443, 255], [506, 287], [514, 381], [476, 437], [348, 458], [231, 435], [159, 406]],
} as const;

export const onPeak = tracing(PEAK.column, PEAK.row, 0, 0);
export const PEAK_ROOT = onPeak(...PEAK.root);
