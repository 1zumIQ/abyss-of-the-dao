import { describe, expect, it } from 'vitest';

import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';

const HMAC_SECRET = Buffer.alloc(32, 9);

describe('consumer subject HMAC configuration', () => {
  it.each([32, 48])('accepts %s random bytes in canonical padded Base64', (byteLength) => {
    const secret = Buffer.alloc(byteLength, 9);
    expect(parseConsumerSubjectRuntimeConfigSchema({
      DAOYUAN_ENVIRONMENT: 'preview',
      CONSUMER_SUBJECT_HMAC_SECRET: secret.toString('base64'),
    })).toEqual({
      config: { environment: 'preview', hmacSecret: Uint8Array.from(secret) },
      invalidVariables: [],
    });
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['31 bytes', Buffer.alloc(31, 9).toString('base64')],
    ['unpadded', HMAC_SECRET.toString('base64').replace(/=+$/u, '')],
    ['the URL alphabet', Buffer.alloc(32, 0xff).toString('base64').replaceAll('/', '_')],
    ['surrounded by whitespace', ` ${HMAC_SECRET.toString('base64')}`],
    ['nonzero unused bits', HMAC_SECRET.toString('base64').replace(/k=$/u, 'l=')],
  ])('rejects a %s secret', (_case, secret) => {
    expect(parseConsumerSubjectRuntimeConfigSchema({
      DAOYUAN_ENVIRONMENT: 'preview',
      CONSUMER_SUBJECT_HMAC_SECRET: secret,
    })).toEqual({ config: null, invalidVariables: ['CONSUMER_SUBJECT_HMAC_SECRET'] });
  });
});
