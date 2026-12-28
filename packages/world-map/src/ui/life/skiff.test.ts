import { expect, it } from 'vitest';
import { skiffAt } from './skiff';

it('drives the hull west past a planted blade, then lifts the blade out of the sand', () => {
  const start = skiffAt(10.15);
  const end = skiffAt(10.91);
  const returning = skiffAt(11.76);
  expect(end.x).toBeLessThan(start.x);
  expect(start.oar.at(0)[1]).toBeLessThan(start.oar.surface);
  expect(end.oar.at(0)[0]).toBeCloseTo(start.oar.at(0)[0]);
  expect(returning.oar.at(0)[1]).toBeGreaterThan(returning.oar.surface);
});

it('keeps the tip clear as he brings the shaft through vertical and lays it down', () => {
  // Interrupt the drive on the slope, in the saddle and on the way into the mist.
  const clearance = [3.5, 10.6, 15.8].flatMap((noticed) => Array.from({ length: 18 }, (_, i) => {
    const pose = skiffAt(noticed + .6 + i * .05, noticed);
    const [x, y] = pose.oar.at(0);
    return y - pose.sand(x - pose.x)[1];
  }));
  expect(Math.min(...clearance)).toBeGreaterThan(0);
});
