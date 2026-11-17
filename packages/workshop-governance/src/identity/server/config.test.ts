import { describe, expect, it } from 'vitest';

import {
  parseWorkshopIdentityKeyConfigSchema,
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
  WorkshopIdentityKeyConfigurationError,
} from './config';

const activeSecret = Buffer.alloc(32, 1).toString('base64');
const retainedSecret = Buffer.alloc(32, 2).toString('base64');
const publisherSecret = Buffer.alloc(32, 3).toString('base64');

function validEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> {
  return {
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: activeSecret },
        retained: [{ keyVersion: 1, key: retainedSecret }],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: publisherSecret },
    }),
    ...overrides,
  };
}

describe('Workshop identity key config', () => {
  it('decodes independent versioned HMAC config without retaining serialized secrets', () => {
    const config = readWorkshopIdentityKeyConfig(validEnvironment());

    expect(config.discordSubjectLookup.active).toMatchObject({ keyVersion: 2 });
    expect(config.discordSubjectLookup.retained).toHaveLength(1);
    expect(config.publisher).toMatchObject({ keyVersion: 3 });
    expect(config.discordSubjectLookup.active.secretKey.type).toBe('secret');
    expect(config.discordSubjectLookup.active.secretKey.symmetricKeySize).toBe(32);
    expect(config.publisher.secretKey.symmetricKeySize).toBe(32);
    expect(config).not.toHaveProperty('sessionSecret');
  });

  it('strips same-version root and data additions from HMAC config envelopes', () => {
    const keyring = JSON.parse(validEnvironment()[
      WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring
    ] ?? '') as { data: Record<string, unknown> };
    const publisher = JSON.parse(validEnvironment()[
      WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey
    ] ?? '') as { data: Record<string, unknown> };
    const config = readWorkshopIdentityKeyConfig(validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        ...keyring,
        rootAddition: true,
        data: { ...keyring.data, dataAddition: true },
      }),
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
        ...publisher,
        rootAddition: true,
        data: { ...publisher.data, dataAddition: true },
      }),
    }));

    expect(config.discordSubjectLookup.active).toMatchObject({ keyVersion: 2 });
    expect(config.publisher).toMatchObject({ keyVersion: 3 });
  });

  it('fails closed for future schema versions and reports only variable names', () => {
    const secretMarker = 'future-secret-must-not-leak';
    const environment = validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 2,
        data: {
          active: { keyVersion: 2, key: activeSecret },
          retained: [],
          secretMarker,
        },
      }),
    });

    expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
    expect(parseWorkshopIdentityKeyConfigSchema(validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
        schemaVersion: 2,
        data: { keyVersion: 3, key: publisherSecret },
      }),
    }))).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey],
    });

    try {
      readWorkshopIdentityKeyConfig(environment);
      throw new Error('Expected Workshop identity config to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(WorkshopIdentityKeyConfigurationError);
      expect(String(error)).not.toContain(secretMarker);
      expect(error).toMatchObject({
        code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
        invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
      });
    }
  });

  it.each([
    Buffer.alloc(31).toString('base64'),
    Buffer.alloc(33).toString('base64'),
    `${Buffer.alloc(32).toString('base64')} `,
    Buffer.alloc(32).toString('base64').replace(/=+$/u, ''),
    Buffer.alloc(32).toString('base64').replace(/A=$/u, 'B='),
    Buffer.alloc(32, 0xff).toString('base64').replaceAll('/', '_'),
  ])('rejects a non-canonical 32-byte secret', (invalidSecret) => {
    const environment = validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
        schemaVersion: 1,
        data: { keyVersion: 3, key: invalidSecret },
      }),
    });

    expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey],
    });
  });

  it('rejects duplicate active and retained lookup key versions', () => {
    const environment = validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          active: { keyVersion: 2, key: activeSecret },
          retained: [{ keyVersion: 2, key: retainedSecret }],
        },
      }),
    });

    expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
  });

  it('rejects lookup rotation entries that reuse key material', () => {
    const environment = validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          active: { keyVersion: 2, key: activeSecret },
          retained: [{ keyVersion: 1, key: activeSecret }],
        },
      }),
    });

    expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
  });

  it('reads the shipped frozen v1 key config bytes at the current reader', () => {
    // Frozen env bytes of the release-revision v1 writers; both key codecs are
    // single-version and private, so the fixtures go through the module's
    // public reader and pin it against those bytes.
    const frozenDiscordSubjectKeyringV1 = '{"schemaVersion":1,"data":{"active":{"keyVersion":2,"key":"AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="},"retained":[{"keyVersion":1,"key":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}]}}';
    const frozenPublisherKeyV1 = '{"schemaVersion":1,"data":{"keyVersion":3,"key":"AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI="}}';
    const config = parseWorkshopIdentityKeyConfigSchema({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: frozenDiscordSubjectKeyringV1,
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: frozenPublisherKeyV1,
    });

    expect(config.invalidVariables).toEqual([]);
    expect(config.config?.discordSubjectLookup.active).toMatchObject({ keyVersion: 2 });
    expect(config.config?.discordSubjectLookup.retained).toHaveLength(1);
    expect(config.config?.publisher).toMatchObject({ keyVersion: 3 });
  });

  it('rejects retained key versions that are not strictly descending', () => {
    const environment = validEnvironment({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          active: { keyVersion: 4, key: activeSecret },
          retained: [
            { keyVersion: 1, key: retainedSecret },
            { keyVersion: 2, key: Buffer.alloc(32, 5).toString('base64') },
          ],
        },
      }),
    });

    expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
  });

  it.each([activeSecret, retainedSecret])(
    'rejects publisher key material reused by the Discord subject keyring',
    (reusedSecret) => {
      const environment = validEnvironment({
        [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
          schemaVersion: 1,
          data: { keyVersion: 3, key: reusedSecret },
        }),
      });

      expect(parseWorkshopIdentityKeyConfigSchema(environment)).toEqual({
        config: null,
        invalidVariables: [
          WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring,
          WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey,
        ],
      });
    },
  );
});
