import { expect, it } from 'vitest';
import { LIP, STEP } from '../art/falling-isle';
import { fallAt, ROUND, turnAbout } from './falling-isle';

it('drops the rubble ahead of the island and carries the turn down through the fold', () => {
  const fall = Array.from({ length: Math.ceil(ROUND * 60) }, (_, frame) => fallAt(frame / 60));
  const first = fall.find(({ chips }) => chips.some(({ y }) => y < LIP[1] / 2));
  expect(first?.island.y).toBeGreaterThan(-1);

  const enter = fall.findIndex(({ island }) => island.y < LIP[1]);
  const before = fall[enter - 1].island;
  const after = fall[enter].island;
  expect(Math.cos(before.roll)).toBeLessThan(0);
  expect(after.roll).toBeGreaterThan(before.roll);
  expect(before.y - after.y).toBeLessThan(1);
  // It still has enough momentum out of the mist to dip below its old perch.
  expect(fall.slice(enter).some(({ island }) => island.y + STEP[1] < -1)).toBe(true);
});

it('meets the next round without moving the roof or any of the loose stones', () => {
  const positions = (t: number) => {
    const { island: { x, y, roll, pitch }, chips } = fallAt(t);
    const at = turnAbout(x, y, roll, pitch);
    return [at(-2, 5), at(5, 1, 3), ...chips.map(({ x, y, angle, size }) => turnAbout(x, y, angle)(size / 2, 0))];
  };
  const last = positions(ROUND - 1 / 60);
  const gaps = positions(0).map(([x, y], i) => Math.hypot(x - last[i][0] - STEP[0], y - last[i][1] - STEP[1]));
  expect(Math.max(...gaps)).toBeLessThan(.05);
});
