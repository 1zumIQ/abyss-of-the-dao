import { expect, it } from 'vitest';
import { createEased, EASE } from './eased';

it('begins where it is sent first, and turns back from where it is by then', () => {
  const eased = createEased();
  const way = [100, EASE.soft] as const;
  expect(eased(1, 0, way)).toBe(1);
  expect(eased(0, 0, way)).toBe(1);
  const halfway = eased(0, 50, way);
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(1);
  expect(eased(1, 50, way)).toBeCloseTo(halfway, 6);
  expect(eased(1, 150, way)).toBe(1);
});

it('is there at once where nothing moves', () => {
  const eased = createEased();
  eased(0, 0, [0, EASE.out]);
  expect(eased(1, 10, [0, EASE.out])).toBe(1);
});
