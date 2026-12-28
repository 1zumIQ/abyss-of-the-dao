import { TURN } from '@daoyuan/world-map/ui/tooling';

type Ink = string | CanvasGradient;

/** Paint on one enlarged cell before laying it into a sheet. */
export function brushes(width: number, height: number, fine: number) {
  const cell = new OffscreenCanvas(width * fine, height * fine);
  const brush = cell.getContext('2d')!;
  brush.scale(fine, fine);
  brush.lineCap = 'round';
  brush.lineJoin = 'round';

  const wash = (ink: CanvasGradient, colours: string[]) => {
    colours.forEach((colour, i) => { ink.addColorStop(i / (colours.length - 1), colour); });
    return ink;
  };
  const across = (x: number, y: number, end: number, below: number, ...colours: string[]) =>
    wash(brush.createLinearGradient(x, y, end, below), colours);
  const round = (x: number, y: number, r: number, ...colours: string[]) =>
    wash(brush.createRadialGradient(x, y, 0, x, y, r), colours);

  function fill(ink: Ink, path: string) {
    brush.fillStyle = ink;
    brush.fill(new Path2D(path));
  }
  function line(ink: Ink, weight: number, path: string) {
    brush.strokeStyle = ink;
    brush.lineWidth = weight;
    brush.stroke(new Path2D(path));
  }
  function dab(ink: Ink, x: number, y: number, w: number, h: number, tilt = 0) {
    brush.fillStyle = ink;
    brush.beginPath();
    brush.ellipse(x, y, w, h, tilt, 0, TURN);
    brush.fill();
  }
  function glow(ink: string, x: number, y: number, w: number, h: number) {
    brush.save();
    brush.translate(x, y);
    brush.scale(w, h);
    dab(round(0, 0, 1, ink, ink.slice(0, 7) + '00'), 0, 0, 1, 1);
    brush.restore();
  }

  return { cell, brush, across, round, fill, line, dab, glow };
}
