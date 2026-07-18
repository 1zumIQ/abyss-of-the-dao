import { describe, expect, it } from '@jest/globals';

import {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import {
  assertAuthSessionKeyIsIndependent,
  WorkshopIdentityKeyIndependenceError,
} from './key-invariants';

const lookupActiveSecret = Buffer.alloc(32, 1);
const lookupRetainedSecret = Buffer.alloc(32, 2);
const publisherSecret = Buffer.alloc(32, 3);
const independentSessionSecret = Buffer.alloc(32, 4);

const workshopConfig = readWorkshopIdentityKeyConfig({
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
    schemaVersion: 1,
    data: {
      active: { keyVersion: 2, key: lookupActiveSecret.toString('base64') },
      retained: [{ keyVersion: 1, key: lookupRetainedSecret.toString('base64') }],
    },
  }),
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
    schemaVersion: 1,
    data: { keyVersion: 1, key: publisherSecret.toString('base64') },
  }),
});

describe('Workshop identity key invariants', () => {
  it('accepts an auth session key independent from all Workshop identity keys', () => {
    expect(() => assertAuthSessionKeyIsIndependent(
      independentSessionSecret,
      workshopConfig,
    )).not.toThrow();
  });

  it.each([
    ['active lookup', lookupActiveSecret],
    ['retained lookup', lookupRetainedSecret],
    ['publisher', publisherSecret],
  ] as const)('rejects an auth session key reused as the %s key', (_label, sessionSecret) => {
    expect(() => assertAuthSessionKeyIsIndependent(sessionSecret, workshopConfig)).toThrow(
      WorkshopIdentityKeyIndependenceError,
    );
  });

  it('fails closed for an invalid session key without exposing key material', () => {
    const secretMarker = Buffer.from('secret-marker');

    try {
      assertAuthSessionKeyIsIndependent(secretMarker, workshopConfig);
      throw new Error('Expected the identity key invariant to fail');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'WORKSHOP_IDENTITY_KEY_INDEPENDENCE_VIOLATION',
      });
      expect(String(error)).not.toContain(secretMarker.toString());
    }
  });
});
