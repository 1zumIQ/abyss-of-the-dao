import { expect, it } from 'vitest';

import { failure, unwrapValidationPersistenceResult } from './persistence-result';

it('raises a persistence failure under its code with the stored cause', () => {
  const cause = new TypeError('Invalid stored validation envelope');

  expect(() => unwrapValidationPersistenceResult(failure('VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', cause)))
    .toThrow(expect.objectContaining({ code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', cause }));
});
