const identityTones = ['gold', 'jade', 'ink'] as const;

export type IdentityTone = (typeof identityTones)[number];

/** A stable avatar tone per key, so one account keeps its colour on every list. */
export function identityTone(key: string): IdentityTone {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return identityTones[hash % identityTones.length]!;
}
