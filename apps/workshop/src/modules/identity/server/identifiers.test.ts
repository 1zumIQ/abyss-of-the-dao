import { describe, expect, it } from '@jest/globals';

import {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
} from './identifiers';

const config = readWorkshopIdentityKeyConfig({
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
    schemaVersion: 1,
    data: {
      active: { keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') },
      retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
    },
  }),
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
    schemaVersion: 1,
    data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
  }),
});

const subject = '123456789012345678';

describe('Workshop identity identifiers', () => {
  it('derives active-first lookup candidates with a purpose-separated full digest', () => {
    expect(deriveDiscordSubjectKeyCandidates(subject, config)).toEqual([
      {
        keyVersion: 2,
        discordSubjectKey:
          'dsk_v2_9c804d762c60fd2689cf2905ecabaf47bb3f48d2d9ecfdff729c978abd237ce7',
        isActive: true,
      },
      {
        keyVersion: 1,
        discordSubjectKey:
          'dsk_v1_b2d876eef8dd4b825d2a1f6c9c7a142200e5602fdd2840f181246df3f6cf7121',
        isActive: false,
      },
    ]);
  });

  it('derives a publisher alias from the independent key and first 16 digest bytes', () => {
    expect(derivePublisherId(subject, config)).toBe(
      'pub_v3_63946616ac52ea881682e0572e8d0745',
    );
  });

  it('keeps the active key first while accepting a staged next lookup key', () => {
    const stagedRotationConfig = readWorkshopIdentityKeyConfig({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          active: { keyVersion: 1, key: Buffer.alloc(32, 6).toString('base64') },
          retained: [{ keyVersion: 2, key: Buffer.alloc(32, 7).toString('base64') }],
        },
      }),
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
        schemaVersion: 1,
        data: { keyVersion: 3, key: Buffer.alloc(32, 8).toString('base64') },
      }),
    });

    expect(deriveDiscordSubjectKeyCandidates(subject, stagedRotationConfig).map((candidate) => ({
      keyVersion: candidate.keyVersion,
      isActive: candidate.isActive,
    }))).toEqual([
      { keyVersion: 1, isActive: true },
      { keyVersion: 2, isActive: false },
    ]);
  });

  it('rejects an unverified Discord subject shape before deriving identifiers', () => {
    expect(() => deriveDiscordSubjectKeyCandidates('not-a-discord-id', config)).toThrow();
    expect(() => derivePublisherId('not-a-discord-id', config)).toThrow();
  });

  it('does not derive the same digest across identity purposes', () => {
    const lookupDigest = deriveDiscordSubjectKeyCandidates(subject, config)[0]
      ?.discordSubjectKey.split('_')[2];
    const publisherDigest = derivePublisherId(subject, {
      ...config,
      publisher: config.discordSubjectLookup.active,
    }).split('_')[2];

    expect(lookupDigest?.slice(0, 32)).not.toBe(publisherDigest);
  });
});
