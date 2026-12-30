/** Flat cover tones; the light ink sits on every one of them, in both themes. */
const packageCoverTones = [
  { background: '#302719', ink: '#f4e8cf' },
  { background: '#1f2d32', ink: '#e1f0ef' },
  { background: '#31242d', ink: '#f3e5ed' },
  { background: '#252d21', ink: '#e8f0e1' },
] as const;

/** The tone that stands in for a package's cover: one per package, on every surface that shows it. */
export function packageCoverTone(packageId: string): (typeof packageCoverTones)[number] {
  let hash = 2_166_136_261;
  for (const character of packageId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return packageCoverTones[(hash >>> 0) % packageCoverTones.length]!;
}
