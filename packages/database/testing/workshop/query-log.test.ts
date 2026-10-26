import { describe, expect, it } from 'vitest';

import { expectValidationSnapshotEnvelopesAreProjected } from '@daoyuan/database/testing/workshop/query-log';

function entry(query: string) {
  return { query, params: [] };
}

const projectedIdentity = entry(
  'select "content_envelope" #> \'{data,catalogHash}\''
  + ' from "workshop_validation_snapshots"',
);

describe('validation snapshot envelope guard', () => {
  it('accepts a request that only projects the envelope identity', () => {
    expect(() => expectValidationSnapshotEnvelopesAreProjected([
      projectedIdentity,
    ])).not.toThrow();
  });

  it.each([
    ['a qualified whole-column read', 'select "workshop_validation_snapshots"'
      + '."content_envelope" from "workshop_validation_snapshots"'],
    ['an aliased whole-column read', 'select "av"."content_envelope"'
      + ' from "workshop_validation_snapshots" "av"'],
    ['an unqualified whole-column read', 'select "content_envelope"'
      + ' from "workshop_validation_snapshots"'],
    ['a whole-column read beside a projection', 'select "content_envelope",'
      + ' "content_envelope" #> \'{data,revision}\''
      + ' from "workshop_validation_snapshots"'],
  ])('rejects %s', (_label, query) => {
    expect(() => expectValidationSnapshotEnvelopesAreProjected([
      entry(query),
    ])).toThrow();
  });

  it('rejects a log that never read the snapshot, so it cannot pass vacuously', () => {
    expect(() => expectValidationSnapshotEnvelopesAreProjected([
      entry('select "display_name" from "workshop_packages"'),
    ])).toThrow();
  });
});
