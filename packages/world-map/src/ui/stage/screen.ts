import type { Lifetime } from '@daoyuan/effect-kit/lifetime';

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
