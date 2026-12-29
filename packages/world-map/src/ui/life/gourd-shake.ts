import { sample } from '../math';

/** One shake of the gourd takes so many beats. */
export const SHAKES = 15;
/** It is a lean, the swing back through the middle and the rest upright, in beats and shares of the lean. */
const SHAKE = [[0, 0], [3.4, 1], [7.4, -.36], [10.6, .13], [13.2, -.04], [SHAKES, 0]];
/** By the beats since a shake began: how far the gourd leans to the side of that. In the end the beast that wears it shakes by the same curve, and the clump around both. */
export const shaken = (since: number, side: number, hard = 1) => since <= 0 || since >= SHAKES ? 0 : side * hard * .54 * sample(SHAKE, since)[1];
