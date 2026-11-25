import { embedHasRandomValues } from '@daoyuan/embed/host/capabilities';

/**
 * Best-effort identifier for non-security-critical script surfaces: real
 * randomness when the engine provides it, a time/random fallback otherwise.
 * Security-relevant tokens must fail closed instead of degrading here.
 *
 * Each Widget instance needs one ID, so read only the shared randomness fact
 * without constructing the full capability snapshot.
 */
export function createEmbedRandomId(targetWindow: Window, bytesLength: number): string {
  const bytes = new Uint8Array(bytesLength);
  const source = (targetWindow as Window & {
    crypto?: { getRandomValues: (array: Uint8Array) => Uint8Array };
  }).crypto;
  if (embedHasRandomValues(targetWindow) && source !== undefined) {
    source.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2).padEnd(16, '0')}`;
}
