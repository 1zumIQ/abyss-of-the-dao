import { describe, expect, it } from 'vitest';
import { changedBy, landOf, onceForAll, type Changed } from './lands';

describe('changedBy', () => {
  it('gives the same set for the same wonders, in whatever order and however often they come', () => {
    expect(changedBy(['deer', 'army', 'deer'])).toBe(changedBy(['army', 'deer']));
    expect(changedBy(['deer'])).not.toBe(changedBy(['army']));
  });
});

it('tells of each wonder by itself how its land lies', () => {
  const changed = changedBy(['army']);
  expect([landOf(changed, 'army'), landOf(changed, 'deer')]).toEqual(['changed', 'untouched']);
});

it('works something out once for each such set', () => {
  const asked: Changed[] = [];
  const many = onceForAll((changed) => { asked.push(changed); return changed.size; });
  expect([many(changedBy(['deer'])), many(changedBy([])), many(changedBy(['deer']))]).toEqual([1, 0, 1]);
  expect(asked).toEqual([changedBy(['deer']), changedBy([])]);
});
