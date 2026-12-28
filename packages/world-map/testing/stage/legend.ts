import '@daoyuan/ui/fonts.css';
import type { Locale } from '@daoyuan/i18n/core';
import type { Legend } from '../../src/ui/art/legend';
import { sayingsOf } from '../../src/ui/messages';
import { drawLegend, lettersFor } from '../../src/ui/stage/legend';
import type { Setting } from './setting';

/** The page's letters. The stage has no stylesheet of the page to take them from. */
const FAMILY = '"Noto Serif SC", "Songti SC", serif';

/** What the login says, as the page writes it for the map. */
export async function legendFor({ width, height, ratio }: Pick<Setting, 'width' | 'height' | 'ratio'>, lang: Locale): Promise<Legend> {
  const sayings = sayingsOf(lang);
  await lettersFor(sayings, FAMILY);
  const { sheet, ...rest } = drawLegend(sayings, FAMILY, Math.min(width, height) * ratio);
  return { ...rest, sheet: sheet && await createImageBitmap(sheet) };
}
