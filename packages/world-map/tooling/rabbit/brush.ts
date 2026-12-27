import { RABBIT_SHEET, TURN } from '@daoyuan/world-map/ui/tooling';

const FINE = 4;
const size = FINE * RABBIT_SHEET.side;
export const cell = new OffscreenCanvas(size, size);
export const brush = cell.getContext('2d')!;
brush.scale(FINE, FINE);
brush.lineCap = 'round';
brush.lineJoin = 'round';

type Ink = string | CanvasGradient;
const wash = (ink: CanvasGradient, colours: string[]) => {
  colours.forEach((colour, i) => { ink.addColorStop(i / (colours.length - 1), colour); });
  return ink;
};
export const across = (x: number, y: number, end: number, below: number, ...colours: string[]) =>
  wash(brush.createLinearGradient(x, y, end, below), colours);
export const round = (x: number, y: number, r: number, ...colours: string[]) =>
  wash(brush.createRadialGradient(x, y, 0, x, y, r), colours);

export function fill(ink: Ink, path: string) {
  brush.fillStyle = ink;
  brush.fill(new Path2D(path));
}
export function line(ink: Ink, weight: number, path: string) {
  brush.strokeStyle = ink;
  brush.lineWidth = weight;
  brush.stroke(new Path2D(path));
}
export function dab(ink: Ink, x: number, y: number, w: number, h: number, tilt = 0) {
  brush.fillStyle = ink;
  brush.beginPath();
  brush.ellipse(x, y, w, h, tilt, 0, TURN);
  brush.fill();
}
export function glow(ink: string, x: number, y: number, w: number, h: number) {
  brush.save();
  brush.translate(x, y);
  brush.scale(w, h);
  dab(round(0, 0, 1, ink, ink.slice(0, 7) + '00'), 0, 0, 1, 1);
  brush.restore();
}
