import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Size as Pixels } from '../render/look';
import type { Size } from './labels';

/** The pixels of a canvas that shows so much in CSS pixels, with so many of its own to each of them. A canvas has only whole ones. */
export const pixelsOf = ({ width, height }: Size, ratio: number): Pixels => ({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), ratio });

/** Calls `changed` whenever a pixel of the screen has another size than before, as on another screen, where the window may keep its size in CSS pixels. Safari does not say so of the zoom of a page, but resizes the window with it. */
export function watchScreen(life: Lifetime, changed: () => void): void {
  let watching = life.child();
  const watch = () => {
    watching.close();
    watching = life.child();
    watching.listen(window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`), 'change', () => {
      watch();
      changed();
    });
  };
  watch();
}
