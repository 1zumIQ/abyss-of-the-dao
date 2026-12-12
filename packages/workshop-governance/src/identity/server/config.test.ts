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

const secretMarker = 'future-secret-must-not-leak';

function keyringEnvironment(data: Readonly<Record<string, unknown>>, schemaVersion = 1) {
  return validEnvironment({
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion,
      data,
    }),
  });
}

function publisherEnvironment(key: string, schemaVersion = 1) {
  return validEnvironment({
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion,
      data: { keyVersion: 3, key },
    }),
  });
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

  it.each([
    ['a future schema version', 2, {
      active: { keyVersion: 2, key: activeSecret },
      retained: [],
      secretMarker,
    }],
    ['duplicate active and retained key versions', 1, {
      active: { keyVersion: 2, key: activeSecret },
      retained: [{ keyVersion: 2, key: retainedSecret }],
    }],
    ['rotation entries that reuse key material', 1, {
      active: { keyVersion: 2, key: activeSecret },
      retained: [{ keyVersion: 1, key: activeSecret }],
    }],
    ['retained key versions that are not strictly descending', 1, {
      active: { keyVersion: 4, key: activeSecret },
      retained: [
        { keyVersion: 1, key: retainedSecret },
        { keyVersion: 2, key: Buffer.alloc(32, 5).toString('base64') },
      ],
    }],
  ])('rejects a Discord subject keyring with %s', (_case, schemaVersion, data) => {
    expect(parseWorkshopIdentityKeyConfigSchema(keyringEnvironment(data, schemaVersion))).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
  });

  it.each([
    ['a future schema version', 2, publisherSecret],
    ['a 31-byte secret', 1, Buffer.alloc(31).toString('base64')],
    ['a 33-byte secret', 1, Buffer.alloc(33).toString('base64')],
    ['a secret with trailing whitespace', 1, `${Buffer.alloc(32).toString('base64')} `],
    ['an unpadded secret', 1, Buffer.alloc(32).toString('base64').replace(/=+$/u, '')],
    ['a secret with non-zero padding bits', 1, Buffer.alloc(32).toString('base64').replace(/A=$/u, 'B=')],
    ['a base64url secret', 1, Buffer.alloc(32, 0xff).toString('base64').replaceAll('/', '_')],
  ])('rejects a publisher key with %s', (_case, schemaVersion, key) => {
    expect(parseWorkshopIdentityKeyConfigSchema(publisherEnvironment(key, schemaVersion))).toEqual({
      config: null,
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey],
    });
  });

  it('throws a configuration error that names only the invalid variables', () => {
    let failure: unknown;
    try {
      readWorkshopIdentityKeyConfig(keyringEnvironment({
        active: { keyVersion: 2, key: activeSecret },
        retained: [],
        secretMarker,
      }, 2));
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(WorkshopIdentityKeyConfigurationError);
    expect(failure).toMatchObject({
      code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
      invalidVariables: [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring],
    });
    expect(String(failure)).not.toContain(secretMarker);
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

  it.each([activeSecret, retainedSecret])(
    'rejects publisher key material reused by the Discord subject keyring',
    (reusedSecret) => {
      expect(parseWorkshopIdentityKeyConfigSchema(publisherEnvironment(reusedSecret))).toEqual({
        config: null,
        invalidVariables: [
          WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring,
          WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey,
        ],
      });
    },
  );
});
