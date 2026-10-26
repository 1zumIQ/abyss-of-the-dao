/**
 * Cards the gallery paints before it can know the layout: the grid's
 * pre-hydration static window, its virtualization threshold, the grid's
 * unmeasured placeholder row, and the loading shell's skeleton count. They
 * share this one number because those are all "the same layout, guessed": a
 * different count would show up as a jump the moment the real cards land. The
 * shell clamps the drawn block to one screen in CSS (see
 * `.c-gallery-loading__grid`) — the shell is server-rendered, so no client
 * measurement can bound that frame.
 */
export const INITIAL_STATIC_CARD_COUNT = 12;
