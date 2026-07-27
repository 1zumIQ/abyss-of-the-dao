import { describe, expect, it } from 'vitest';

import {
  parseWorkshopRegistryHistoryAdoptionArguments,
} from './adopt-current-history';

describe('Registry current-history adoption CLI', () => {
  it('defaults to a read-only dry-run', () => {
    expect(parseWorkshopRegistryHistoryAdoptionArguments(['preview'])).toEqual({
      target: 'preview',
      mode: 'dry-run',
    });
    expect(parseWorkshopRegistryHistoryAdoptionArguments(['production'])).toEqual({
      target: 'production',
      mode: 'dry-run',
    });
  });

  it('requires the explicit apply flag for writes', () => {
    expect(parseWorkshopRegistryHistoryAdoptionArguments([
      'preview',
      '--apply',
    ])).toEqual({
      target: 'preview',
      mode: 'apply',
    });
    for (const arguments_ of [
      [],
      ['prod'],
      ['preview', '--write'],
      ['production', '--apply', 'extra'],
    ]) {
      expect(() => parseWorkshopRegistryHistoryAdoptionArguments(
        arguments_,
      )).toThrow('arguments are invalid');
    }
  });
});
