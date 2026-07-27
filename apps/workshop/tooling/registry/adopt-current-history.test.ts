import { describe, expect, it } from 'vitest';

import {
  WorkshopRegistryHistoryAdoptionError,
} from '@/modules/registry/server/history-adoption';

import {
  formatWorkshopRegistryHistoryAdoptionFailure,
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

  it('reports only stable operator stages for source failures', () => {
    expect(formatWorkshopRegistryHistoryAdoptionFailure(
      new WorkshopRegistryHistoryAdoptionError(
        'REGISTRY_HISTORY_SOURCE_INVALID',
        {
          cause: new Error('provider detail must stay hidden'),
          operatorStage: 'chronology',
        },
      ),
    )).toBe('REGISTRY_HISTORY_SOURCE_INVALID:chronology');
    expect(formatWorkshopRegistryHistoryAdoptionFailure(
      new Error('provider detail must stay hidden'),
    )).toBe('Workshop Registry history adoption failed');
  });
});
