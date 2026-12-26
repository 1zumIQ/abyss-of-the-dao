import type { Extent } from '@daoyuan/world-map/atlas';
import { CITY_SHEET, citySpot } from '../art/wonders';
import { smooth } from '../math';

/** Red in the time sheet runs from the first stone to the last finial. The wind leaves two and a half seconds of daylight. */
export const CITY_TIME = {
  first: .8, gate: 2.85, crowd: 4.6, last: 5.1, sunset: 5.6,
  wind: 8.1, buried: 9.5, clear: 10.35, out: 11.65, daylight: 12.15, end: 13.5,
} as const;

function framing(near: number): Extent {
  const x = 804 + (CITY_SHEET.windowX - 804) * near * .82;
  const y = 474 + (CITY_SHEET.windowY - 474) * near;
  const across = 720 - 250 * near;
  const down = 409 - 135 * near;
  return [...citySpot(x - across, y + down), ...citySpot(x + across, y - down)];
}

const basin = framing(0);
const tower = framing(1);

/** First frame the basin, then come a little closer to the last lit window before giving the view back. */
export function cityViewAt(since: number) {
  const { wind, out, end } = CITY_TIME;
  const near = smooth((since - wind - .7) / 2.1);
  return {
    bounds: near === 0 ? basin : near === 1 ? tower : framing(near),
    behind: null,
    share: smooth(since / 1.75) * smooth((end - since) / (end - out)),
  };
}
