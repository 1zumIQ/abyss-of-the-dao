import { describe, expect, it } from 'vitest';

import {
  workshopDataInvalidations,
  workshopDataKeys,
} from './keys';

describe('Workshop SWR resource keys', () => {
  it('normalizes pagination into primitive identity segments', () => {
    const query = {
      schemaVersion: 1 as const,
      data: {
        packageType: 'mod' as const,
        cursor: {
          submittedAt: '2026-07-24T00:00:00.000Z',
          submissionId: '01984120-276b-7000-8000-000000000001',
        },
        limit: 30,
      },
    };

    expect(workshopDataKeys.reviewQueue(query)).toEqual([
      'workshop-data',
      'review',
      'queue',
      'mod',
      '2026-07-24T00:00:00.000Z',
      '01984120-276b-7000-8000-000000000001',
      30,
    ]);
  });

  it('pins findings and revision projections to their immutable identity', () => {
    expect(workshopDataKeys.validationFindings('draft', 'run', 100)).toEqual([
      'workshop-data',
      'authoring',
      'validation-findings',
      'draft',
      'run',
      100,
    ]);
    expect(workshopDataKeys.draftDiff('draft', 7)).toEqual([
      'workshop-data',
      'authoring',
      'draft-diff',
      'draft',
      7,
    ]);
    expect(workshopDataKeys.reviewSubmissionEntry('submission', 'entry'))
      .toEqual([
        'workshop-data',
        'review',
        'submission-entry',
        'submission',
        'entry',
      ]);
  });

  it('never adds session or credential identity to a resource key', () => {
    const history = { cursor: null, limit: 50 };
    const releases = { cursor: null, limit: 50 };
    const keys = [
      workshopDataKeys.authoringDashboard(),
      workshopDataKeys.reviewQueue({
        data: { packageType: 'all', cursor: null, limit: 30 },
      }),
      workshopDataKeys.reviewSubmission('submission'),
      workshopDataKeys.reviewSubmissionDiff('submission'),
      workshopDataKeys.reviewSubmissionSection('submission', {
        kind: 'relations',
        offset: 0,
      }),
      workshopDataKeys.reviewSubmissionEntry('submission', 'entry'),
      workshopDataKeys.reviewPublication('publication'),
      workshopDataKeys.administrationPublishers({
        status: 'all',
        role: 'all',
        cursor: null,
        limit: 50,
      }),
      workshopDataKeys.administrationPublisherDetail('publisher', {
        punishments: history,
        releases,
        roles: history,
      }),
      workshopDataKeys.administrationPackages({
        packageType: 'all',
        deletion: 'all',
        cursor: null,
        limit: 50,
      }),
      workshopDataKeys.administrationPackageReleases('package', releases),
      workshopDataKeys.administrationCardManifest(undefined),
      workshopDataKeys.validationRun('draft', 'run'),
      workshopDataKeys.validationFindings('draft', 'run', 0),
      workshopDataKeys.draftDiff('draft', 1),
      workshopDataKeys.draftResolutionPreview('draft', 1),
      workshopDataKeys.registryTargetSearch('snow'),
    ];
    const serialized = JSON.stringify(keys);
    expect(serialized).not.toMatch(/session|cookie|credential|principal|dpop/iu);
  });

  it('enumerates exact mutation invalidations without cache predicates', () => {
    expect(workshopDataInvalidations.authoringPackageChanged()).toEqual([
      workshopDataKeys.authoringDashboard(),
    ]);
    expect(workshopDataInvalidations.reviewClaimChanged('submission')).toEqual([
      workshopDataKeys.reviewSubmission('submission'),
    ]);
    expect(workshopDataInvalidations.reviewDecisionChanged('submission')).toEqual([
      workshopDataKeys.reviewSubmission('submission'),
    ]);
    expect(workshopDataInvalidations.reviewPublicationRetried('publication'))
      .toEqual([
        workshopDataKeys.reviewPublication('publication'),
        ...(['all', 'dlc', 'mod'] as const).map((packageType) => (
          workshopDataKeys.reviewPublicationOperations({
            packageType,
            cursor: null,
            limit: 20,
          })
        )),
      ]);
    const publisherQueries = {
      punishments: { cursor: null, limit: 50 },
      releases: { cursor: null, limit: 50 },
      roles: { cursor: null, limit: 50 },
    };
    expect(workshopDataInvalidations.administrationPublisherChanged(
      'publisher',
      publisherQueries,
    )).toEqual([
      workshopDataKeys.administrationPublisherDetail(
        'publisher',
        publisherQueries,
      ),
    ]);
    const packagesQuery = {
      packageType: 'all',
      deletion: 'all',
      cursor: null,
      limit: 50,
    };
    expect(workshopDataInvalidations.administrationPackageChanged(packagesQuery))
      .toEqual([workshopDataKeys.administrationPackages(packagesQuery)]);
  });
});
