import { mix } from '@daoyuan/world-map/ui/tooling';

const within64 = (value: bigint) => BigInt.asUintN(64, value);
/** Numbers that look like chance and are the same every time: the next one from 0 to 1, or between two others. */
export function diceOf(seed: number) {
  let state = within64(BigInt(seed * 1000) * 0x9e37_79b9_7f4a_7c15n) | 1n;
  const next = () => {
    state ^= within64(state << 13n);
    state ^= state >> 7n;
    state ^= within64(state << 17n);
    return Number(state >> 40n) / 2 ** 24;
  };
  return { next, between: (low: number, high: number) => mix(low, high, next()) };
}
