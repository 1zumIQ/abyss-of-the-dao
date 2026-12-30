/** A stationary map with the controls and labels out of the way. */
export const AT_REST = {
  seconds: 1 / 60, pan: [0, 0], held: false, moving: false, flying: false, passing: false, unnamed: false, chosen: new Set<string>(),
  signage: { signs: [], grown: -1, mini: false, small: false, told: null },
} as const;
