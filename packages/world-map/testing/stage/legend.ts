import '@daoyuan/ui/fonts.css';
import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Locale } from '@daoyuan/i18n/core';
import { sayingsOf } from '../../src/ui/messages';
import { createLegend, type Faces } from '../../src/ui/stage/legend';
import { pixelsOf } from '../../src/ui/stage/screen';
import type { Setting } from './setting';

/** The page's faces. The stage has no stylesheet of the page to take them from. */
const FACES: Faces = { plain: '"Noto Sans SC", "PingFang SC", sans-serif', serif: '"Noto Serif SC", "Songti SC", serif' };

/** Writes what the login says for each stage that it is given, as the page does for the map. */
export function createStageLegend(life: Lifetime, lang: Locale, onWritten: Parameters<typeof createLegend>[1]) {
  const legend = createLegend(life, onWritten);
  return (stage: Pick<Setting, 'width' | 'height' | 'ratio'>) => {
    const { width, height } = pixelsOf(stage, stage.ratio);
    legend.write(sayingsOf(lang), FACES, Math.min(width, height));
  };
}
