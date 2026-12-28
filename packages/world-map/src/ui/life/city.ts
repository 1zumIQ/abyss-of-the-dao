import { citySpot } from '../art/city';
import { under } from '../art/ground';

/** Red in the time sheet runs from the first stone to the last finial. The wind leaves two and a half seconds of daylight. */
export const CITY_TIME = {
  first: .8, gate: 2.85, crowd: 4.6, last: 5.1, sunset: 5.6,
  wind: 8.1, buried: 9.5, clear: 10.35, out: 11.65, daylight: 12.15, end: 13.5,
} as const;

/** The whole basin, from the gate to the eastern tower. The last lit window stays a small light far off in the dunes. */
const BASIN = under([citySpot(84, 883), citySpot(1524, 65)]);

export const CITY_COURSE = {
  lasts: () => CITY_TIME.end, shot: { view: () => ({ bounds: BASIN }), times: [0, 1.75, CITY_TIME.out, CITY_TIME.end] },
} as const;
