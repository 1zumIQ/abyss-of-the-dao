/** Seconds after the press. The ice lights first, then the snow. Its glints linger after the upper rim has gone. */
export const SUNSET_TIME = { thaw: .85, kindle: 2.65, sink: 6.95, cold: 8.85, end: 10.55 } as const;

export const SUNSET_COURSE = { lasts: () => SUNSET_TIME.end } as const;
