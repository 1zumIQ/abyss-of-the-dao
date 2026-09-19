/**
 * Cards the gallery paints before it can know the layout: the grid's
 * pre-hydration static window, its virtualization threshold, the grid's
 * unmeasured placeholder row, and the first-screen skeleton's count until its
 * box can be measured (after that the skeleton covers the first screen on its
 * own — see `@daoyuan/ui/first-screen-tiles`). They share this one number
 * because those are all "the same layout, guessed": a different count would
 * show up as a jump the moment the real cards land.
 */
export const INITIAL_STATIC_CARD_COUNT = 12;
