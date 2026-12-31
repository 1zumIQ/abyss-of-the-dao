/** Seconds from the tap. The lower sheet runs out well before the upper one breaks free. */
export const FALL_TIME = { cut: .94, drained: 1.77, release: 3.64, impact: 4.38, clear: 6.16, end: 7.26 } as const;

export const FALLS_COURSE = { lasts: () => FALL_TIME.end } as const;
