/**
 * Cards the gallery paints before it can know the layout: the grid's
 * pre-hydration static window, its virtualization threshold, and the
 * placeholder count of both first-screen skeletons (the route loading shell and
 * the grid's unmeasured row). They share this one number because the skeleton
 * and the grid replacing it must come out the same height — otherwise the first
 * screen jumps the moment the real cards land.
 */
export const INITIAL_STATIC_CARD_COUNT = 12;
