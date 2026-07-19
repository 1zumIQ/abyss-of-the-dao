import { describe, expect, it } from '@jest/globals';

import {
  parseCardManifestCoreVersion,
  parsePublisherAdministrationDetailQueries,
  parsePublisherAdministrationListQuery,
} from './query';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const eventId = '019b1022-8a8e-7a86-96e8-3d458ac39601';

describe('Workshop administration page queries', () => {
  it('decodes the publisher filters and stable cursor', () => {
    expect(parsePublisherAdministrationListQuery({
      status: 'banned',
      role: 'admin',
      cursor: publisherId,
    })).toEqual({
      status: 'banned',
      role: 'admin',
      cursor: publisherId,
      limit: 50,
    });
  });

  it('rejects duplicate, unknown, and partial cursor fields', () => {
    expect(parsePublisherAdministrationListQuery({ status: ['active', 'banned'] }))
      .toBeNull();
    expect(parsePublisherAdministrationListQuery({ privateFilter: 'value' }))
      .toBeNull();
    expect(parsePublisherAdministrationDetailQueries({
      punishmentCursorOccurredAt: '2026-07-19T01:00:00.000Z',
    })).toBeNull();
    expect(parsePublisherAdministrationDetailQueries({
      roleCursorOccurredAt: '2026-07-19T01:00:00.000Z',
      roleCursorEventId: eventId,
      releaseCursorPackageId: 'dlc:daoyuan.snow',
    })).toBeNull();
  });

  it('accepts complete independent history cursors', () => {
    expect(parsePublisherAdministrationDetailQueries({
      punishmentCursorOccurredAt: '2026-07-19T01:00:00.000Z',
      punishmentCursorEventId: eventId,
    })?.punishments.cursor).toEqual({
      occurredAt: '2026-07-19T01:00:00.000Z',
      eventId,
    });
  });

  it('keeps the CardManifest selector exact and singleton', () => {
    expect(parseCardManifestCoreVersion({ coreVersion: '5.2.0' })).toBe('5.2.0');
    expect(parseCardManifestCoreVersion({ coreVersion: ['5.1.0', '5.2.0'] }))
      .toBeNull();
  });
});
