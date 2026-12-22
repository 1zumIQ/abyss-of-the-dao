import { describe, expect, it } from 'vitest';

import {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import {
  deriveDiscordSubjectKeys,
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
  it('derives active-first lookup keys with a purpose-separated full digest', () => {
    const active = 'dsk_v2_9c804d762c60fd2689cf2905ecabaf47bb3f48d2d9ecfdff729c978abd237ce7';
    expect(deriveDiscordSubjectKeys(subject, config)).toEqual({
      active,
      all: [active, 'dsk_v1_b2d876eef8dd4b825d2a1f6c9c7a142200e5602fdd2840f181246df3f6cf7121'],
    });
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

    const { active, all } = deriveDiscordSubjectKeys(subject, stagedRotationConfig);
    expect(active).toMatch(/^dsk_v1_/u);
    expect(all).toEqual([active, expect.stringMatching(/^dsk_v2_/u)]);
  });

  it('rejects an unverified Discord subject shape before deriving identifiers', () => {
    expect(() => deriveDiscordSubjectKeys('not-a-discord-id', config)).toThrow();
    expect(() => derivePublisherId('not-a-discord-id', config)).toThrow();
  });

  it('does not derive the same digest across identity purposes', () => {
    const lookupDigest = deriveDiscordSubjectKeys(subject, config).active.split('_')[2];
    const publisherDigest = derivePublisherId(subject, {
      ...config,
      publisher: config.discordSubjectLookup.active,
    }).split('_')[2];

    expect(lookupDigest?.slice(0, 32)).not.toBe(publisherDigest);
  });
});
