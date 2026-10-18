import { describe, expect, it } from 'vitest';

import { derivePseudonymousConsumerSubject } from './subject';

describe('shared pseudonymous consumer subject', () => {
  it('preserves the stable v1 subject derivation contract', () => {
    expect(derivePseudonymousConsumerSubject('123456789012345678', {
      environment: 'preview',
      hmacSecret: Buffer.alloc(32, 7),
    })).toBe('4f69d298cc9c2c2a63bfca2b3e489fa913ef45a52ddda3481721c35b32c3f4b5');
  });

  it('separates environments and rejects invalid source material', () => {
    const config = {
      environment: 'preview' as const,
      hmacSecret: Buffer.alloc(32, 7),
    };
    expect(derivePseudonymousConsumerSubject('account', config))
      .not.toBe(derivePseudonymousConsumerSubject('account', {
        ...config,
        environment: 'production',
      }));
    expect(() => derivePseudonymousConsumerSubject('', config)).toThrow();
    expect(() => derivePseudonymousConsumerSubject('account', {
      ...config,
      hmacSecret: Buffer.alloc(31),
    })).toThrow();
  });
});
