import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';

/** Fetches the letters of some texts, each with the font that it is in. Those that cannot be had are replaced by the system's, as everywhere on the page. */
export const lettersOf = (texts: Iterable<readonly [font: string, text: string]>) => Promise.allSettled(Array.from(texts, ([font, text]) => document.fonts.load(font, text)));

/** What has been written on a canvas, and who gets it as a sheet. */
type Written = Readonly<{ canvas: HTMLCanvasElement; send(sheet: ImageBitmap): void }>;

/** Writes on a sheet with the page's own letters, and only anew where that would change something. Whatever is written later takes the place of what is still on its way. */
export function createWriting(life: Lifetime) {
  let writing = life.child();
  let written = '';
  return {
    /** Forgets what was written, so that it is written again for a map that begins anew. */
    forget() { written = ''; },
    /** Writes as `draw` does once the `letters` are there, unless the last time was for the same `key`. */
    write(key: string, letters: Effect.Effect<unknown>, draw: () => Written | undefined) {
      if (key === written) return;
      written = key;
      writing.close();
      writing = life.child();
      writing.await(letters, () => {
        const drawn = draw();
        // Where there was no canvas to be had it is tried again with the next change of the page.
        if (!drawn) written = '';
        else writing.await(Effect.promise(() => createImageBitmap(drawn.canvas)), (outcome) => { if (outcome.kind === 'succeeded') drawn.send(outcome.value); });
      });
    },
  };
}
