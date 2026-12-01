import { describe, expect, it } from 'vitest';

import {
  expectEnvelopeColumnsAreProjected,
  expectValidationSnapshotEnvelopesAreProjected,
} from '@daoyuan/database/testing/workshop/query-log';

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

describe('envelope column projection guard', () => {
  const columns = ['input_envelope', 'submission_candidate_envelope'];
  const projectedPlan = entry(
    'select "input_envelope" #- \'{data,approvalCatalog}\' from "workshop_release_publications"',
  );
  const projectedEntry = entry(
    'select "workshop_validation_runs"."submission_candidate_envelope" -> \'schemaVersion\','
    + ' "workshop_validation_runs"."submission_candidate_envelope" -> \'data\' -> \'assets\''
    + ' from "workshop_validation_runs"',
  );

  it('accepts a request that reads each column only through JSON operators', () => {
    expect(() => expectEnvelopeColumnsAreProjected([
      projectedPlan,
      projectedEntry,
    ], columns)).not.toThrow();
  });

  it.each([
    ['a qualified whole-column read', 'select "workshop_release_publications"'
      + '."input_envelope" from "workshop_release_publications"'],
    ['an unqualified whole-column read through a view', 'select "submission_candidate_envelope"'
      + ' from "workshop_submission_lineage"'],
  ])('rejects %s beside the projections', (_label, query) => {
    expect(() => expectEnvelopeColumnsAreProjected([
      projectedPlan,
      projectedEntry,
      entry(query),
    ], columns)).toThrow();
  });

  it('rejects a log that never read one of the columns, so it cannot pass vacuously', () => {
    expect(() => expectEnvelopeColumnsAreProjected([projectedPlan], columns)).toThrow();
  });
});
