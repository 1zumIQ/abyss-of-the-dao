import { describe, expect, it } from 'vitest';

import { WorkshopCleanupAdministrationError } from '@daoyuan/workshop-administration/domain';
import { WorkshopImageError } from '@daoyuan/domain/assets';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import {
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WorkshopModerationError,
  WorkshopReleaseModerationError,
} from '@daoyuan/workshop-governance/moderation/domain';
import { WorkshopReviewError } from '@daoyuan/review/domain';
import { WorkshopValidationError } from '@daoyuan/validation/domain';
import { WorkshopValidationAdmissionError } from '@daoyuan/validation/server/admission-error';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

import {
  projectWorkshopCleanupAdministrationHttpError,
  workshopCleanupAdministrationHttpError,
} from '../admin/_lib/cleanup-http';
import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../admin/_lib/http';
import {
  projectWorkshopModerationHttpError,
  workshopModerationHttpError,
} from '../admin/packages/_lib/http';
import { projectWorkshopAssetError, workshopAssetError } from '../assets/_lib/http';
import {
  projectWorkshopAuthoringHttpError,
  workshopAuthoringHttpError,
} from '../authoring/_lib/http';
import {
  projectWorkshopDraftAssetError,
  workshopDraftAssetError,
} from '../drafts/_lib/asset-http';
import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from '../registry/_lib/http';
import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpError,
} from '../review/_lib/http';
import {
  projectWorkshopPublicationHttpError,
  workshopPublicationHttpError,
} from '../review/publications/_lib/http';
import {
  projectWorkshopValidationHttpError,
  workshopValidationHttpError,
} from '../validation/_lib/http';

// Shipped error envelopes: every code of every area keeps its exact status,
// public code, outcome flag and no-store headers. The English `message` is
// presentation (clients localise by `code`), so only its presence, its schema
// bound and the absence of private error detail are asserted.

const API_HEADERS = Object.freeze({
  'cache-control': 'private, no-store',
  'cloudflare-cdn-cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive',
});

const ADMIN_HEADERS = Object.freeze({
  ...API_HEADERS,
  'cross-origin-resource-policy': 'same-origin',
});

/** Private detail carried by every thrown error; no envelope may echo it. */
const SECRET = 'secret-detail-5c1e9a-postgres://admin:hunter2@db.internal';

type Expected = Readonly<{
  status: number;
  code: string;
  outcomeUnknown?: boolean;
  headers?: Readonly<Record<string, string>>;
}>;

type Area = Readonly<{
  headers: Readonly<Record<string, string>>;
  /** Areas whose schema always carries `outcomeUnknown`. */
  outcomeField?: boolean;
}>;

type ProjectionRow = readonly [label: string, error: unknown, expected: Expected];

function e(status: number, code: string, more: Omit<Expected, 'status' | 'code'> = {}): Expected {
  return { status, code, ...more };
}

function rows<T extends Readonly<Record<string, Expected>>>(
  table: T,
): Array<readonly [keyof T & string, Expected]> {
  return Object.entries(table) as Array<readonly [keyof T & string, Expected]>;
}

function domainRows<Code extends string>(
  label: string,
  create: (code: Code, message: string) => Error,
  table: Readonly<Partial<Record<Code, Expected>>>,
): ProjectionRow[] {
  return (Object.entries(table) as Array<[Code, Expected]>)
    .map(([code, expected]) => [`${label} ${code}`, create(code, SECRET), expected]);
}

function coded(code: string): Error {
  return Object.assign(new Error(SECRET), { code });
}

async function expectEnvelope(response: Response, area: Area, expected: Expected): Promise<void> {
  const text = await response.text();
  expect(response.status).toBe(expected.status);
  expect(Object.fromEntries(response.headers)).toEqual({
    ...area.headers,
    ...expected.headers,
    'content-length': String(new TextEncoder().encode(text).byteLength),
    'content-type': 'application/json; charset=utf-8',
  });
  const outcomeUnknown = expected.outcomeUnknown ?? (area.outcomeField ? false : undefined);
  const body = JSON.parse(text) as { data: { message: string } };
  expect(body).toEqual({
    schemaVersion: 1,
    data: {
      code: expected.code,
      message: expect.any(String),
      ...(outcomeUnknown === undefined ? {} : { outcomeUnknown }),
    },
  });
  expect(body.data.message.length).toBeGreaterThan(0);
  expect(body.data.message.length).toBeLessThanOrEqual(256);
  expect(text).not.toContain(SECRET);
}

async function expectOutcome(
  outcome: WorkshopHttpFailureOutcome,
  area: Area,
  expected: Expected,
): Promise<void> {
  expect(outcome).toMatchObject({ code: expected.code, status: expected.status });
  await expectEnvelope(outcome.response, area, expected);
}

const SERVICE_UNAVAILABLE = e(503, 'SERVICE_UNAVAILABLE');

/** Transport codes every area except the Registry shares. */
const TRANSPORT = Object.freeze({
  INVALID_REQUEST: e(400, 'INVALID_REQUEST'),
  PAYLOAD_TOO_LARGE: e(413, 'PAYLOAD_TOO_LARGE'),
  UNSUPPORTED_MEDIA_TYPE: e(415, 'UNSUPPORTED_MEDIA_TYPE'),
  AUTHENTICATION_REQUIRED: e(401, 'AUTHENTICATION_REQUIRED'),
  FORBIDDEN: e(403, 'FORBIDDEN'),
  NOT_FOUND: e(404, 'NOT_FOUND'),
  SERVICE_UNAVAILABLE,
});

type IdentityCode = ConstructorParameters<typeof WorkshopIdentityError>[0];

/** Administration hides banned and missing profiles as missing resources. */
const ADMIN_IDENTITY = {
  AUTHENTICATION_REQUIRED: e(401, 'AUTHENTICATION_REQUIRED'),
  PROFILE_BANNED: e(404, 'NOT_FOUND'),
  FORBIDDEN: e(403, 'FORBIDDEN'),
  IDENTITY_CONFLICT: SERVICE_UNAVAILABLE,
  PUBLISHER_ID_COLLISION: SERVICE_UNAVAILABLE,
  PROFILE_USAGE_MISSING: SERVICE_UNAVAILABLE,
  TARGET_PROFILE_NOT_FOUND: e(404, 'NOT_FOUND'),
  BOOTSTRAP_ALREADY_COMPLETED: SERVICE_UNAVAILABLE,
} satisfies Record<IdentityCode, Expected>;

/** Author-facing areas forbid banned profiles and hide identity faults. */
const API_IDENTITY = {
  AUTHENTICATION_REQUIRED: e(401, 'AUTHENTICATION_REQUIRED'),
  PROFILE_BANNED: e(403, 'FORBIDDEN'),
  FORBIDDEN: e(403, 'FORBIDDEN'),
  IDENTITY_CONFLICT: SERVICE_UNAVAILABLE,
  PUBLISHER_ID_COLLISION: SERVICE_UNAVAILABLE,
  PROFILE_USAGE_MISSING: SERVICE_UNAVAILABLE,
  TARGET_PROFILE_NOT_FOUND: SERVICE_UNAVAILABLE,
  BOOTSTRAP_ALREADY_COMPLETED: SERVICE_UNAVAILABLE,
} satisfies Record<IdentityCode, Expected>;

/** The public Registry never surfaces identity failures. */
const REGISTRY_IDENTITY = {
  AUTHENTICATION_REQUIRED: SERVICE_UNAVAILABLE,
  PROFILE_BANNED: SERVICE_UNAVAILABLE,
  FORBIDDEN: SERVICE_UNAVAILABLE,
  IDENTITY_CONFLICT: SERVICE_UNAVAILABLE,
  PUBLISHER_ID_COLLISION: SERVICE_UNAVAILABLE,
  PROFILE_USAGE_MISSING: SERVICE_UNAVAILABLE,
  TARGET_PROFILE_NOT_FOUND: SERVICE_UNAVAILABLE,
  BOOTSTRAP_ALREADY_COMPLETED: SERVICE_UNAVAILABLE,
} satisfies Record<IdentityCode, Expected>;

/** Identity, unknown and outcome-unknown failures every projector handles. */
function sharedRows(
  identity: Readonly<Record<IdentityCode, Expected>>,
  outcomeUnknown?: boolean,
): ProjectionRow[] {
  return [
    ...domainRows('identity', (code: IdentityCode, message) => new WorkshopIdentityError(code, message), identity),
    ['unknown', new Error(SECRET), SERVICE_UNAVAILABLE],
    [
      'outcome-unknown',
      new WorkshopMutationOutcomeUnknownError(new Error(SECRET)),
      outcomeUnknown === undefined ? SERVICE_UNAVAILABLE : e(503, 'SERVICE_UNAVAILABLE', { outcomeUnknown }),
    ],
  ];
}

describe('cleanup administration errors', () => {
  const area: Area = { headers: ADMIN_HEADERS };
  const domain = {
    CLEANUP_RESOURCE_NOT_FOUND: e(404, 'NOT_FOUND'),
    CLEANUP_STATE_CONFLICT: e(409, 'CLEANUP_STATE_CONFLICT'),
    MUTATION_ID_CONFLICT: e(409, 'MUTATION_ID_CONFLICT'),
    CLEANUP_DATA_INTEGRITY_FAILED: SERVICE_UNAVAILABLE,
  };

  it.each(rows({ ...TRANSPORT, ...domain }))('renders %s', (code, expected) => (
    expectEnvelope(workshopCleanupAdministrationHttpError(code), area, expected)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopCleanupAdministrationHttpError('INVALID_REQUEST', 418), area, e(418, 'INVALID_REQUEST'))
  ));

  it.each([
    ...domainRows('domain', (code: keyof typeof domain, message) => new WorkshopCleanupAdministrationError(code, message), domain),
    ...sharedRows(ADMIN_IDENTITY),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopCleanupAdministrationHttpError(error), area, expected)
  ));
});

describe('publisher administration errors', () => {
  const area: Area = { headers: ADMIN_HEADERS };
  const domain = {
    PUBLISHER_NOT_FOUND: e(404, 'PUBLISHER_NOT_FOUND'),
    ADMIN_STATE_CONFLICT: e(409, 'ADMIN_STATE_CONFLICT'),
    MUTATION_ID_CONFLICT: e(409, 'MUTATION_ID_CONFLICT'),
    LAST_ACTIVE_ADMIN: e(409, 'LAST_ACTIVE_ADMIN'),
    ADMIN_DATA_INTEGRITY_FAILED: e(503, 'ADMIN_DATA_INTEGRITY_FAILED'),
  };

  it.each(rows({ ...TRANSPORT, ...domain }))('renders %s', (code, expected) => (
    expectEnvelope(workshopPublisherAdminHttpError(code), area, expected)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopPublisherAdminHttpError('INVALID_REQUEST', 418), area, e(418, 'INVALID_REQUEST'))
  ));

  it.each([
    ...domainRows(
      'domain',
      (code: keyof typeof domain, message) => new WorkshopPublisherAdministrationError(code, message),
      { ...domain, PUBLISHER_NOT_FOUND: e(404, 'NOT_FOUND') },
    ),
    ...sharedRows(ADMIN_IDENTITY, true),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopPublisherAdminHttpError(error), area, expected)
  ));
});

describe('moderation errors', () => {
  const area: Area = { headers: ADMIN_HEADERS };
  const domain = {
    PACKAGE_NOT_FOUND: e(404, 'NOT_FOUND'),
    PACKAGE_STATE_CONFLICT: e(409, 'PACKAGE_STATE_CONFLICT'),
    MUTATION_ID_CONFLICT: e(409, 'MUTATION_ID_CONFLICT'),
    MODERATION_DATA_INTEGRITY_FAILED: SERVICE_UNAVAILABLE,
    RELEASE_NOT_FOUND: e(404, 'NOT_FOUND'),
    RELEASE_STATE_CONFLICT: e(409, 'RELEASE_STATE_CONFLICT'),
    RELEASE_MODERATION_DATA_INTEGRITY_FAILED: SERVICE_UNAVAILABLE,
  };

  it.each(rows({ ...TRANSPORT, ...domain }))('renders %s', (code, expected) => (
    expectEnvelope(workshopModerationHttpError(code), area, expected)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopModerationHttpError('INVALID_REQUEST', 418), area, e(418, 'INVALID_REQUEST'))
  ));

  it.each([
    ...domainRows('package', (code: ConstructorParameters<typeof WorkshopModerationError>[0], message) => new WorkshopModerationError(code, message), {
      PACKAGE_NOT_FOUND: domain.PACKAGE_NOT_FOUND,
      PACKAGE_STATE_CONFLICT: domain.PACKAGE_STATE_CONFLICT,
      MUTATION_ID_CONFLICT: domain.MUTATION_ID_CONFLICT,
      MODERATION_DATA_INTEGRITY_FAILED: domain.MODERATION_DATA_INTEGRITY_FAILED,
    }),
    ...domainRows('release', (code: ConstructorParameters<typeof WorkshopReleaseModerationError>[0], message) => new WorkshopReleaseModerationError(code, message), {
      RELEASE_NOT_FOUND: domain.RELEASE_NOT_FOUND,
      RELEASE_STATE_CONFLICT: domain.RELEASE_STATE_CONFLICT,
      MUTATION_ID_CONFLICT: domain.MUTATION_ID_CONFLICT,
      RELEASE_MODERATION_DATA_INTEGRITY_FAILED: domain.RELEASE_MODERATION_DATA_INTEGRITY_FAILED,
    }),
    ...sharedRows(ADMIN_IDENTITY),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopModerationHttpError(error), area, expected)
  ));
});

// Asset, authoring and draft-asset renderers take the status from their caller,
// so their domain codes are pinned through the projectors, which own the status.

describe('assets errors', () => {
  const area: Area = { headers: API_HEADERS };
  const domain = {
    UPLOAD_INTENT_NOT_FOUND: e(404, 'UPLOAD_INTENT_NOT_FOUND'),
    UPLOAD_INTENT_EXPIRED: e(410, 'UPLOAD_INTENT_EXPIRED'),
    UPLOAD_INTENT_STATE_CONFLICT: e(409, 'UPLOAD_INTENT_STATE_CONFLICT'),
    UPLOAD_DECLARED_SIZE_MISMATCH: e(422, 'UPLOAD_DECLARED_SIZE_MISMATCH'),
    PRIVATE_BLOB_QUOTA_EXCEEDED: e(413, 'PRIVATE_BLOB_QUOTA_EXCEEDED'),
    SOURCE_SIZE_EXCEEDED: e(413, 'SOURCE_SIZE_EXCEEDED'),
    SOURCE_MEDIA_TYPE_UNSUPPORTED: e(415, 'SOURCE_MEDIA_TYPE_UNSUPPORTED'),
    SOURCE_MEDIA_TYPE_MISMATCH: e(415, 'SOURCE_MEDIA_TYPE_MISMATCH'),
    SOURCE_ANIMATION_NOT_ALLOWED: e(422, 'SOURCE_ANIMATION_NOT_ALLOWED'),
    SOURCE_DIMENSIONS_INVALID: e(422, 'SOURCE_DIMENSIONS_INVALID'),
    SOURCE_PIXEL_LIMIT_EXCEEDED: e(422, 'SOURCE_PIXEL_LIMIT_EXCEEDED'),
    SOURCE_EDGE_LIMIT_EXCEEDED: e(422, 'SOURCE_EDGE_LIMIT_EXCEEDED'),
    SOURCE_DECODE_FAILED: e(422, 'SOURCE_DECODE_FAILED'),
    NORMALIZED_SIZE_EXCEEDED: e(413, 'NORMALIZED_SIZE_EXCEEDED'),
    NORMALIZATION_CAPACITY_EXCEEDED: e(429, 'NORMALIZATION_CAPACITY_EXCEEDED', { headers: { 'retry-after': '1' } }),
    NORMALIZATION_FAILED: e(422, 'NORMALIZATION_FAILED'),
    NORMALIZATION_PROVIDER_UNAVAILABLE: e(503, 'NORMALIZATION_PROVIDER_UNAVAILABLE'),
    PRIVATE_IMAGE_NOT_FOUND: e(404, 'PRIVATE_IMAGE_NOT_FOUND'),
    PRIVATE_IMAGE_NOT_AVAILABLE: e(404, 'PRIVATE_IMAGE_NOT_AVAILABLE'),
    ASSET_NOT_FOUND: e(404, 'ASSET_NOT_FOUND'),
    ASSET_PATH_CONFLICT: e(409, 'ASSET_PATH_CONFLICT'),
    DRAFT_NOT_EDITABLE: e(409, 'DRAFT_NOT_EDITABLE'),
    DRAFT_REVISION_CONFLICT: e(409, 'DRAFT_REVISION_CONFLICT'),
  };

  it.each(rows(TRANSPORT))('renders %s', (code, expected) => (
    expectEnvelope(workshopAssetError(code, expected.status), area, expected)
  ));

  it.each([
    ...domainRows('domain', (code: keyof typeof domain, message) => new WorkshopImageError(code, message), domain),
    ...sharedRows(API_IDENTITY),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopAssetError(error), area, expected)
  ));
});

const AUTHORING_DOMAIN = {
  DRAFT_NOT_FOUND: e(404, 'DRAFT_NOT_FOUND'),
  DRAFT_NOT_EDITABLE: e(409, 'DRAFT_NOT_EDITABLE'),
  DRAFT_REVISION_CONFLICT: e(409, 'DRAFT_REVISION_CONFLICT'),
  DRAFT_DATA_INVALID: e(503, 'DRAFT_DATA_INVALID'),
  ENTRY_NOT_FOUND: e(404, 'ENTRY_NOT_FOUND'),
  ENTRY_IDENTITY_CHANGED: e(409, 'ENTRY_IDENTITY_CHANGED'),
  ENTRY_CONVERSION_INVALID: e(422, 'ENTRY_CONVERSION_INVALID'),
  ENTRY_ORDER_INVALID: e(422, 'ENTRY_ORDER_INVALID'),
  RELATION_TARGET_UNAVAILABLE: e(422, 'RELATION_TARGET_UNAVAILABLE'),
  STYLE_NOT_FOUND: e(404, 'STYLE_NOT_FOUND'),
  STYLE_PATH_CONFLICT: e(409, 'STYLE_PATH_CONFLICT'),
  STYLE_ORDER_INVALID: e(422, 'STYLE_ORDER_INVALID'),
  ASSET_NOT_FOUND: e(404, 'ASSET_NOT_FOUND'),
  ASSET_PATH_CONFLICT: e(409, 'ASSET_PATH_CONFLICT'),
  ASSET_REFERENCE_PARSE_FAILED: e(422, 'ASSET_REFERENCE_PARSE_FAILED'),
  AUTHORING_SECTION_TOO_LARGE: e(413, 'AUTHORING_SECTION_TOO_LARGE'),
  MUTABLE_DRAFT_QUOTA_EXCEEDED: e(413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED'),
  PACKAGE_NOT_FOUND: e(404, 'PACKAGE_NOT_FOUND'),
  PACKAGE_RELEASE_NOT_FOUND: e(409, 'PACKAGE_RELEASE_NOT_FOUND'),
  PACKAGE_RELEASE_DATA_INVALID: e(503, 'PACKAGE_RELEASE_DATA_INVALID'),
  PACKAGE_WORKFLOW_ACTIVE: e(409, 'PACKAGE_WORKFLOW_ACTIVE'),
  PACKAGE_ALREADY_PUBLISHED: e(409, 'PACKAGE_ALREADY_PUBLISHED'),
  PACKAGE_SLUG_CONFLICT: e(409, 'PACKAGE_SLUG_CONFLICT'),
  CREATE_REQUEST_CONFLICT: e(409, 'CREATE_REQUEST_CONFLICT'),
  PROFILE_USAGE_NOT_FOUND: e(503, 'PROFILE_USAGE_NOT_FOUND'),
};

const AUTHORING_PROJECTIONS = [
  ...domainRows(
    'domain',
    (code: keyof typeof AUTHORING_DOMAIN, message) => new WorkshopAuthoringError(code, message),
    AUTHORING_DOMAIN,
  ),
  ...sharedRows(API_IDENTITY),
];

describe('authoring errors', () => {
  const area: Area = { headers: API_HEADERS };

  it.each(rows({
    ...TRANSPORT,
    DRAFT_DIFF_UNAVAILABLE: e(422, 'DRAFT_DIFF_UNAVAILABLE'),
    DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE: e(422, 'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE'),
  }))('renders %s', (code, expected) => (
    expectEnvelope(workshopAuthoringHttpError(code, expected.status), area, expected)
  ));

  it.each(AUTHORING_PROJECTIONS)('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopAuthoringHttpError(error), area, expected)
  ));
});

describe('draft assets errors', () => {
  const area: Area = { headers: API_HEADERS };

  it.each(rows(TRANSPORT))('renders %s', (code, expected) => (
    expectEnvelope(workshopDraftAssetError(code, expected.status), area, expected)
  ));

  it.each(AUTHORING_PROJECTIONS)('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopDraftAssetError(error), area, expected)
  ));
});

describe('registry errors', () => {
  const area: Area = { headers: API_HEADERS };

  it.each(rows({
    INVALID_REQUEST: e(400, 'INVALID_REQUEST'),
    UNAUTHORIZED: e(401, 'UNAUTHORIZED'),
    RATE_LIMITED: e(429, 'RATE_LIMITED'),
    NOT_FOUND: e(404, 'NOT_FOUND'),
    SERVICE_UNAVAILABLE,
  }))('renders %s', (code, expected) => (
    expectEnvelope(workshopRegistryHttpError(code), area, expected)
  ));

  it('merges caller headers', () => (
    expectEnvelope(
      workshopRegistryHttpError('INVALID_REQUEST', { 'Retry-After': '7' }),
      area,
      e(400, 'INVALID_REQUEST', { headers: { 'retry-after': '7' } }),
    )
  ));

  it.each([
    ...([
      ['INVALID_CURSOR', e(400, 'INVALID_REQUEST')],
      ['CURSOR_QUERY_MISMATCH', e(400, 'INVALID_REQUEST')],
      ['PACKAGE_NOT_FOUND', e(404, 'NOT_FOUND')],
      ['RELEASE_NOT_FOUND', e(404, 'NOT_FOUND')],
      ['PUBLISHER_NOT_FOUND', e(404, 'NOT_FOUND')],
      ['REGISTRY_UNAVAILABLE', SERVICE_UNAVAILABLE],
    ] as const).map(([code, expected]): ProjectionRow => [`domain ${code}`, coded(code), expected]),
    ...sharedRows(REGISTRY_IDENTITY),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopRegistryHttpError(error), area, expected)
  ));
});

describe('review errors', () => {
  const area: Area = { headers: API_HEADERS, outcomeField: true };
  const domain = {
    SUBMISSION_NOT_FOUND: e(404, 'SUBMISSION_NOT_FOUND'),
    SUBMISSION_NOT_REVIEWABLE: e(409, 'SUBMISSION_NOT_REVIEWABLE'),
    SUBMISSION_ALREADY_DECIDED: e(409, 'SUBMISSION_ALREADY_DECIDED'),
    SUBMISSION_SNAPSHOT_CONFLICT: e(409, 'SUBMISSION_SNAPSHOT_CONFLICT'),
    REVIEW_FORBIDDEN: e(403, 'REVIEW_FORBIDDEN'),
    REVIEW_OWNER_INELIGIBLE: e(409, 'REVIEW_OWNER_INELIGIBLE'),
    REVIEW_DEPENDENCY_INVALID: e(422, 'REVIEW_DEPENDENCY_INVALID'),
    REVIEW_FEEDBACK_LOCATOR_INVALID: e(422, 'REVIEW_FEEDBACK_LOCATOR_INVALID'),
    REVIEW_REVISION_CONFLICT: e(409, 'REVIEW_REVISION_CONFLICT'),
    REVIEW_DATA_INTEGRITY_FAILED: e(503, 'REVIEW_DATA_INTEGRITY_FAILED'),
    REVIEW_INFRASTRUCTURE_FAILED: e(503, 'REVIEW_INFRASTRUCTURE_FAILED'),
  };

  it.each(rows({ ...TRANSPORT, ...domain }))('renders %s', (code, expected) => (
    expectEnvelope(workshopReviewHttpError(code), area, expected)
  ));

  it('keeps an explicit status and outcome flag', () => (
    expectEnvelope(workshopReviewHttpError('INVALID_REQUEST', 418, true), area, e(418, 'INVALID_REQUEST', { outcomeUnknown: true }))
  ));

  it.each([
    ...domainRows('domain', (code: keyof typeof domain, message) => new WorkshopReviewError(code, message), domain),
    ...sharedRows(API_IDENTITY, true),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopReviewHttpError(error), area, expected)
  ));
});

describe('publications errors', () => {
  const area: Area = { headers: API_HEADERS, outcomeField: true };

  it.each(rows({
    ...TRANSPORT,
    PUBLICATION_NOT_RETRYABLE: e(409, 'PUBLICATION_NOT_RETRYABLE'),
    PUBLICATION_CONFLICT: e(409, 'PUBLICATION_CONFLICT'),
  }))('renders %s', (code, expected) => (
    expectEnvelope(workshopPublicationHttpError(code), area, expected)
  ));

  it('keeps an explicit status and outcome flag', () => (
    expectEnvelope(workshopPublicationHttpError('INVALID_REQUEST', 418, true), area, e(418, 'INVALID_REQUEST', { outcomeUnknown: true }))
  ));

  it.each([
    ...([
      ['PUBLICATION_NOT_FOUND', e(404, 'NOT_FOUND')],
      ['PUBLICATION_STATE_CONFLICT', e(409, 'PUBLICATION_NOT_RETRYABLE')],
      ['PUBLICATION_FENCE_LOST', e(409, 'PUBLICATION_CONFLICT')],
      ['OTHER', SERVICE_UNAVAILABLE],
    ] as const).map(([code, expected]): ProjectionRow => [`domain ${code}`, coded(code), expected]),
    ...sharedRows(API_IDENTITY, true),
  ])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopPublicationHttpError(error), area, expected)
  ));
});

describe('validation errors', () => {
  const area: Area = { headers: API_HEADERS };
  const domain = {
    DRAFT_NOT_FOUND: e(404, 'DRAFT_NOT_FOUND'),
    DRAFT_NOT_EDITABLE: e(409, 'DRAFT_NOT_EDITABLE'),
    DRAFT_REVISION_CONFLICT: e(409, 'DRAFT_REVISION_CONFLICT'),
    VALIDATION_RUN_NOT_FOUND: e(404, 'VALIDATION_RUN_NOT_FOUND'),
    SOURCE_BINDING_INVALID: e(422, 'SOURCE_BINDING_INVALID'),
    INHERITED_SOURCE_UNAVAILABLE: e(409, 'INHERITED_SOURCE_UNAVAILABLE'),
    CATALOG_SNAPSHOT_FAILED: e(503, 'CATALOG_SNAPSHOT_FAILED'),
    VALIDATION_INFRASTRUCTURE_FAILED: e(503, 'VALIDATION_INFRASTRUCTURE_FAILED'),
    VALIDATION_RATE_LIMITED: e(429, 'VALIDATION_RATE_LIMITED'),
    VALIDATION_CAPACITY_EXCEEDED: e(429, 'VALIDATION_CAPACITY_EXCEEDED'),
    VALIDATION_SNAPSHOT_QUOTA_EXCEEDED: e(409, 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED'),
    VALIDATION_BLOCKED: e(422, 'VALIDATION_BLOCKED'),
    VALIDATION_RUN_STALE: e(409, 'VALIDATION_RUN_STALE'),
    SUBMISSION_CONFLICT: e(409, 'SUBMISSION_CONFLICT'),
    MUTABLE_DRAFT_QUOTA_EXCEEDED: e(413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED'),
  };

  it.each(rows({ ...TRANSPORT, ...domain }))('renders %s', (code, expected) => (
    expectEnvelope(workshopValidationHttpError(code), area, expected)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopValidationHttpError('INVALID_REQUEST', 418), area, e(418, 'INVALID_REQUEST'))
  ));

  // Admission waits round up to whole Retry-After seconds.
  const retryAfter = { headers: { 'retry-after': '3' } };

  it.each([
    ...domainRows('domain', (code: keyof typeof domain, message) => new WorkshopValidationError(code, message), domain),
    ['admission VALIDATION_RATE_LIMITED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_RATE_LIMITED'), e(429, 'VALIDATION_RATE_LIMITED', retryAfter)],
    ['admission VALIDATION_CAPACITY_EXCEEDED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_CAPACITY_EXCEEDED'), e(429, 'VALIDATION_CAPACITY_EXCEEDED', retryAfter)],
    ['admission VALIDATION_INFRASTRUCTURE_FAILED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_INFRASTRUCTURE_FAILED'), e(429, 'SERVICE_UNAVAILABLE', retryAfter)],
    ...sharedRows(API_IDENTITY),
  ] satisfies ProjectionRow[])('projects %s', (_label, error, expected) => (
    expectOutcome(projectWorkshopValidationHttpError(error), area, expected)
  ));
});
