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
// headers and body bytes.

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

function coded(code: string): Error {
  return Object.assign(new Error('private'), { code });
}

async function expectEnvelope(
  response: Response,
  baseHeaders: Readonly<Record<string, string>>,
  status: number,
  data: Readonly<Record<string, unknown>>,
  headers: Readonly<Record<string, string>> = {},
): Promise<void> {
  const body = JSON.stringify({ schemaVersion: 1, data });
  expect(response.status).toBe(status);
  expect(Object.fromEntries(response.headers)).toEqual({
    ...baseHeaders,
    ...headers,
    'content-length': String(new TextEncoder().encode(body).byteLength),
    'content-type': 'application/json; charset=utf-8',
  });
  await expect(response.text()).resolves.toBe(body);
}

async function expectOutcome(
  outcome: WorkshopHttpFailureOutcome,
  baseHeaders: Readonly<Record<string, string>>,
  status: number,
  data: Readonly<{ code: string }>,
  headers?: Readonly<Record<string, string>>,
): Promise<void> {
  expect(outcome).toMatchObject({ code: data.code, status });
  await expectEnvelope(outcome.response, baseHeaders, status, data, headers);
}

describe('cleanup administration errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'Invalid cleanup administration request.' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'Cleanup administration request is too large.' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported cleanup administration request format.' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified main-site session is required.' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'This account does not have cleanup administration permission.' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested cleanup resource does not exist.' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['CLEANUP_RESOURCE_NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested cleanup resource does not exist.' }],
    ['CLEANUP_STATE_CONFLICT', 409, { code: 'CLEANUP_STATE_CONFLICT', message: 'Cleanup state has changed. Reload before continuing.' }],
    ['MUTATION_ID_CONFLICT', 409, { code: 'MUTATION_ID_CONFLICT', message: 'This mutation ID has already been used by another command.' }],
    ['CLEANUP_DATA_INTEGRITY_FAILED', 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopCleanupAdministrationHttpError(code), ADMIN_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopCleanupAdministrationHttpError('INVALID_REQUEST', 418), ADMIN_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'Invalid cleanup administration request.' })
  ));

  it.each([
    ['domain CLEANUP_RESOURCE_NOT_FOUND', new WorkshopCleanupAdministrationError('CLEANUP_RESOURCE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested cleanup resource does not exist.' }],
    ['domain CLEANUP_STATE_CONFLICT', new WorkshopCleanupAdministrationError('CLEANUP_STATE_CONFLICT', 'private'), 409, { code: 'CLEANUP_STATE_CONFLICT', message: 'Cleanup state has changed. Reload before continuing.' }],
    ['domain MUTATION_ID_CONFLICT', new WorkshopCleanupAdministrationError('MUTATION_ID_CONFLICT', 'private'), 409, { code: 'MUTATION_ID_CONFLICT', message: 'This mutation ID has already been used by another command.' }],
    ['domain CLEANUP_DATA_INTEGRITY_FAILED', new WorkshopCleanupAdministrationError('CLEANUP_DATA_INTEGRITY_FAILED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified main-site session is required.' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested cleanup resource does not exist.' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'This account does not have cleanup administration permission.' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested cleanup resource does not exist.' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'Cleanup administration is temporarily unavailable.' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopCleanupAdministrationHttpError(error), ADMIN_HEADERS, status, data, headers)
  ));
});

describe('publisher administration errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop publisher administration request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop publisher administration request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop publisher administration media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'Workshop administration permission is required' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop administration resource does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['PUBLISHER_NOT_FOUND', 404, { code: 'PUBLISHER_NOT_FOUND', message: 'The requested Workshop administration resource does not exist' }],
    ['ADMIN_STATE_CONFLICT', 409, { code: 'ADMIN_STATE_CONFLICT', message: 'The Workshop publisher state changed before this request' }],
    ['MUTATION_ID_CONFLICT', 409, { code: 'MUTATION_ID_CONFLICT', message: 'The Workshop administration mutation ID is already in use' }],
    ['LAST_ACTIVE_ADMIN', 409, { code: 'LAST_ACTIVE_ADMIN', message: 'The last active Workshop administrator must be retained' }],
    ['ADMIN_DATA_INTEGRITY_FAILED', 503, { code: 'ADMIN_DATA_INTEGRITY_FAILED', message: 'The Workshop publisher administration data is unavailable' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopPublisherAdminHttpError(code), ADMIN_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopPublisherAdminHttpError('INVALID_REQUEST', 418), ADMIN_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'The Workshop publisher administration request is invalid' })
  ));

  it.each([
    ['domain PUBLISHER_NOT_FOUND', new WorkshopPublisherAdministrationError('PUBLISHER_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop administration resource does not exist' }],
    ['domain ADMIN_STATE_CONFLICT', new WorkshopPublisherAdministrationError('ADMIN_STATE_CONFLICT', 'private'), 409, { code: 'ADMIN_STATE_CONFLICT', message: 'The Workshop publisher state changed before this request' }],
    ['domain MUTATION_ID_CONFLICT', new WorkshopPublisherAdministrationError('MUTATION_ID_CONFLICT', 'private'), 409, { code: 'MUTATION_ID_CONFLICT', message: 'The Workshop administration mutation ID is already in use' }],
    ['domain LAST_ACTIVE_ADMIN', new WorkshopPublisherAdministrationError('LAST_ACTIVE_ADMIN', 'private'), 409, { code: 'LAST_ACTIVE_ADMIN', message: 'The last active Workshop administrator must be retained' }],
    ['domain ADMIN_DATA_INTEGRITY_FAILED', new WorkshopPublisherAdministrationError('ADMIN_DATA_INTEGRITY_FAILED', 'private'), 503, { code: 'ADMIN_DATA_INTEGRITY_FAILED', message: 'The Workshop publisher administration data is unavailable' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop administration resource does not exist' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'Workshop administration permission is required' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop administration resource does not exist' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publisher administration service is unavailable', outcomeUnknown: true }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopPublisherAdminHttpError(error), ADMIN_HEADERS, status, data, headers)
  ));
});

describe('moderation errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop moderation request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop moderation request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop moderation request media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'Workshop administration permission is required' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['PACKAGE_NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['PACKAGE_STATE_CONFLICT', 409, { code: 'PACKAGE_STATE_CONFLICT', message: 'The Workshop package moderation state has changed' }],
    ['MUTATION_ID_CONFLICT', 409, { code: 'MUTATION_ID_CONFLICT', message: 'The Workshop package moderation mutation ID is already in use' }],
    ['MODERATION_DATA_INTEGRITY_FAILED', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['RELEASE_NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['RELEASE_STATE_CONFLICT', 409, { code: 'RELEASE_STATE_CONFLICT', message: 'The Workshop release moderation state has changed' }],
    ['RELEASE_MODERATION_DATA_INTEGRITY_FAILED', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopModerationHttpError(code), ADMIN_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopModerationHttpError('INVALID_REQUEST', 418), ADMIN_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'The Workshop moderation request is invalid' })
  ));

  it.each([
    ['package PACKAGE_NOT_FOUND', new WorkshopModerationError('PACKAGE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['package PACKAGE_STATE_CONFLICT', new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private'), 409, { code: 'PACKAGE_STATE_CONFLICT', message: 'The Workshop package moderation state has changed' }],
    ['package MUTATION_ID_CONFLICT', new WorkshopModerationError('MUTATION_ID_CONFLICT', 'private'), 409, { code: 'MUTATION_ID_CONFLICT', message: 'The Workshop package moderation mutation ID is already in use' }],
    ['package MODERATION_DATA_INTEGRITY_FAILED', new WorkshopModerationError('MODERATION_DATA_INTEGRITY_FAILED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['release RELEASE_NOT_FOUND', new WorkshopReleaseModerationError('RELEASE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['release RELEASE_STATE_CONFLICT', new WorkshopReleaseModerationError('RELEASE_STATE_CONFLICT', 'private'), 409, { code: 'RELEASE_STATE_CONFLICT', message: 'The Workshop release moderation state has changed' }],
    ['release MUTATION_ID_CONFLICT', new WorkshopReleaseModerationError('MUTATION_ID_CONFLICT', 'private'), 409, { code: 'MUTATION_ID_CONFLICT', message: 'The Workshop moderation mutation ID is already in use' }],
    ['release RELEASE_MODERATION_DATA_INTEGRITY_FAILED', new WorkshopReleaseModerationError('RELEASE_MODERATION_DATA_INTEGRITY_FAILED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'Workshop administration permission is required' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop moderation service is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopModerationHttpError(error), ADMIN_HEADERS, status, data, headers)
  ));
});

describe('assets errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop asset request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop asset request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop asset request media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop asset operation is not permitted' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop asset endpoint does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['UPLOAD_INTENT_NOT_FOUND', 404, { code: 'UPLOAD_INTENT_NOT_FOUND', message: 'The requested image upload does not exist' }],
    ['UPLOAD_INTENT_EXPIRED', 410, { code: 'UPLOAD_INTENT_EXPIRED', message: 'The requested image upload has expired' }],
    ['UPLOAD_INTENT_STATE_CONFLICT', 409, { code: 'UPLOAD_INTENT_STATE_CONFLICT', message: 'The image upload is not in the required state' }],
    ['UPLOAD_DECLARED_SIZE_MISMATCH', 422, { code: 'UPLOAD_DECLARED_SIZE_MISMATCH', message: 'The uploaded image size does not match its declaration' }],
    ['PRIVATE_BLOB_QUOTA_EXCEEDED', 413, { code: 'PRIVATE_BLOB_QUOTA_EXCEEDED', message: 'The Workshop private image quota would be exceeded' }],
    ['SOURCE_SIZE_EXCEEDED', 413, { code: 'SOURCE_SIZE_EXCEEDED', message: 'The source image is too large' }],
    ['SOURCE_MEDIA_TYPE_UNSUPPORTED', 415, { code: 'SOURCE_MEDIA_TYPE_UNSUPPORTED', message: 'The source image type is not supported' }],
    ['SOURCE_MEDIA_TYPE_MISMATCH', 415, { code: 'SOURCE_MEDIA_TYPE_MISMATCH', message: 'The source image type does not match its bytes' }],
    ['SOURCE_ANIMATION_NOT_ALLOWED', 422, { code: 'SOURCE_ANIMATION_NOT_ALLOWED', message: 'Animated source images are not supported' }],
    ['SOURCE_DIMENSIONS_INVALID', 422, { code: 'SOURCE_DIMENSIONS_INVALID', message: 'The source image dimensions are invalid' }],
    ['SOURCE_PIXEL_LIMIT_EXCEEDED', 422, { code: 'SOURCE_PIXEL_LIMIT_EXCEEDED', message: 'The source image has too many pixels' }],
    ['SOURCE_EDGE_LIMIT_EXCEEDED', 422, { code: 'SOURCE_EDGE_LIMIT_EXCEEDED', message: 'A source image edge is too large' }],
    ['SOURCE_DECODE_FAILED', 422, { code: 'SOURCE_DECODE_FAILED', message: 'The source image could not be decoded' }],
    ['NORMALIZED_SIZE_EXCEEDED', 413, { code: 'NORMALIZED_SIZE_EXCEEDED', message: 'The normalized image is too large' }],
    ['NORMALIZATION_CAPACITY_EXCEEDED', 429, { code: 'NORMALIZATION_CAPACITY_EXCEEDED', message: 'Image normalization is busy; retry shortly' }, { 'retry-after': '1' }],
    ['NORMALIZATION_FAILED', 422, { code: 'NORMALIZATION_FAILED', message: 'The source image could not be normalized' }],
    ['NORMALIZATION_PROVIDER_UNAVAILABLE', 503, { code: 'NORMALIZATION_PROVIDER_UNAVAILABLE', message: 'Image normalization provider is temporarily unavailable' }],
    ['PRIVATE_IMAGE_NOT_FOUND', 404, { code: 'PRIVATE_IMAGE_NOT_FOUND', message: 'The requested private image does not exist' }],
    ['PRIVATE_IMAGE_NOT_AVAILABLE', 404, { code: 'PRIVATE_IMAGE_NOT_AVAILABLE', message: 'The requested private image is unavailable' }],
    ['ASSET_NOT_FOUND', 404, { code: 'ASSET_NOT_FOUND', message: 'The requested draft asset does not exist' }],
    ['ASSET_PATH_CONFLICT', 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested draft asset path is already in use' }],
    ['DRAFT_NOT_EDITABLE', 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['DRAFT_REVISION_CONFLICT', 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopAssetError(code, status), API_HEADERS, status, data, headers)
  ));

  it.each([
    ['domain UPLOAD_INTENT_NOT_FOUND', new WorkshopImageError('UPLOAD_INTENT_NOT_FOUND', 'private'), 404, { code: 'UPLOAD_INTENT_NOT_FOUND', message: 'The requested image upload does not exist' }],
    ['domain UPLOAD_INTENT_EXPIRED', new WorkshopImageError('UPLOAD_INTENT_EXPIRED', 'private'), 410, { code: 'UPLOAD_INTENT_EXPIRED', message: 'The requested image upload has expired' }],
    ['domain UPLOAD_INTENT_STATE_CONFLICT', new WorkshopImageError('UPLOAD_INTENT_STATE_CONFLICT', 'private'), 409, { code: 'UPLOAD_INTENT_STATE_CONFLICT', message: 'The image upload is not in the required state' }],
    ['domain UPLOAD_DECLARED_SIZE_MISMATCH', new WorkshopImageError('UPLOAD_DECLARED_SIZE_MISMATCH', 'private'), 422, { code: 'UPLOAD_DECLARED_SIZE_MISMATCH', message: 'The uploaded image size does not match its declaration' }],
    ['domain PRIVATE_BLOB_QUOTA_EXCEEDED', new WorkshopImageError('PRIVATE_BLOB_QUOTA_EXCEEDED', 'private'), 413, { code: 'PRIVATE_BLOB_QUOTA_EXCEEDED', message: 'The Workshop private image quota would be exceeded' }],
    ['domain SOURCE_SIZE_EXCEEDED', new WorkshopImageError('SOURCE_SIZE_EXCEEDED', 'private'), 413, { code: 'SOURCE_SIZE_EXCEEDED', message: 'The source image is too large' }],
    ['domain SOURCE_MEDIA_TYPE_UNSUPPORTED', new WorkshopImageError('SOURCE_MEDIA_TYPE_UNSUPPORTED', 'private'), 415, { code: 'SOURCE_MEDIA_TYPE_UNSUPPORTED', message: 'The source image type is not supported' }],
    ['domain SOURCE_MEDIA_TYPE_MISMATCH', new WorkshopImageError('SOURCE_MEDIA_TYPE_MISMATCH', 'private'), 415, { code: 'SOURCE_MEDIA_TYPE_MISMATCH', message: 'The source image type does not match its bytes' }],
    ['domain SOURCE_ANIMATION_NOT_ALLOWED', new WorkshopImageError('SOURCE_ANIMATION_NOT_ALLOWED', 'private'), 422, { code: 'SOURCE_ANIMATION_NOT_ALLOWED', message: 'Animated source images are not supported' }],
    ['domain SOURCE_DIMENSIONS_INVALID', new WorkshopImageError('SOURCE_DIMENSIONS_INVALID', 'private'), 422, { code: 'SOURCE_DIMENSIONS_INVALID', message: 'The source image dimensions are invalid' }],
    ['domain SOURCE_PIXEL_LIMIT_EXCEEDED', new WorkshopImageError('SOURCE_PIXEL_LIMIT_EXCEEDED', 'private'), 422, { code: 'SOURCE_PIXEL_LIMIT_EXCEEDED', message: 'The source image has too many pixels' }],
    ['domain SOURCE_EDGE_LIMIT_EXCEEDED', new WorkshopImageError('SOURCE_EDGE_LIMIT_EXCEEDED', 'private'), 422, { code: 'SOURCE_EDGE_LIMIT_EXCEEDED', message: 'A source image edge is too large' }],
    ['domain SOURCE_DECODE_FAILED', new WorkshopImageError('SOURCE_DECODE_FAILED', 'private'), 422, { code: 'SOURCE_DECODE_FAILED', message: 'The source image could not be decoded' }],
    ['domain NORMALIZED_SIZE_EXCEEDED', new WorkshopImageError('NORMALIZED_SIZE_EXCEEDED', 'private'), 413, { code: 'NORMALIZED_SIZE_EXCEEDED', message: 'The normalized image is too large' }],
    ['domain NORMALIZATION_CAPACITY_EXCEEDED', new WorkshopImageError('NORMALIZATION_CAPACITY_EXCEEDED', 'private'), 429, { code: 'NORMALIZATION_CAPACITY_EXCEEDED', message: 'Image normalization is busy; retry shortly' }, { 'retry-after': '1' }],
    ['domain NORMALIZATION_FAILED', new WorkshopImageError('NORMALIZATION_FAILED', 'private'), 422, { code: 'NORMALIZATION_FAILED', message: 'The source image could not be normalized' }],
    ['domain NORMALIZATION_PROVIDER_UNAVAILABLE', new WorkshopImageError('NORMALIZATION_PROVIDER_UNAVAILABLE', 'private'), 503, { code: 'NORMALIZATION_PROVIDER_UNAVAILABLE', message: 'Image normalization provider is temporarily unavailable' }],
    ['domain PRIVATE_IMAGE_NOT_FOUND', new WorkshopImageError('PRIVATE_IMAGE_NOT_FOUND', 'private'), 404, { code: 'PRIVATE_IMAGE_NOT_FOUND', message: 'The requested private image does not exist' }],
    ['domain PRIVATE_IMAGE_NOT_AVAILABLE', new WorkshopImageError('PRIVATE_IMAGE_NOT_AVAILABLE', 'private'), 404, { code: 'PRIVATE_IMAGE_NOT_AVAILABLE', message: 'The requested private image is unavailable' }],
    ['domain ASSET_NOT_FOUND', new WorkshopImageError('ASSET_NOT_FOUND', 'private'), 404, { code: 'ASSET_NOT_FOUND', message: 'The requested draft asset does not exist' }],
    ['domain ASSET_PATH_CONFLICT', new WorkshopImageError('ASSET_PATH_CONFLICT', 'private'), 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested draft asset path is already in use' }],
    ['domain DRAFT_NOT_EDITABLE', new WorkshopImageError('DRAFT_NOT_EDITABLE', 'private'), 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['domain DRAFT_REVISION_CONFLICT', new WorkshopImageError('DRAFT_REVISION_CONFLICT', 'private'), 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop asset operation is not permitted' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop asset operation is not permitted' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop asset service is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopAssetError(error), API_HEADERS, status, data, headers)
  ));
});

describe('authoring errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop authoring request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop authoring request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop authoring request media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop authoring operation is not permitted' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop authoring endpoint does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['DRAFT_DIFF_UNAVAILABLE', 422, { code: 'DRAFT_DIFF_UNAVAILABLE', message: 'The Workshop draft must be valid before it can be compared' }],
    ['DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE', 422, { code: 'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE', message: 'The Workshop draft must contain valid package and relation data before it can be resolved' }],
    ['DRAFT_NOT_FOUND', 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['DRAFT_NOT_EDITABLE', 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['DRAFT_REVISION_CONFLICT', 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['DRAFT_DATA_INVALID', 503, { code: 'DRAFT_DATA_INVALID', message: 'The Workshop draft data is temporarily unavailable' }],
    ['ENTRY_NOT_FOUND', 404, { code: 'ENTRY_NOT_FOUND', message: 'The requested Workshop entry does not exist' }],
    ['ENTRY_IDENTITY_CHANGED', 409, { code: 'ENTRY_IDENTITY_CHANGED', message: 'A server-owned Workshop entry identity cannot be changed' }],
    ['ENTRY_CONVERSION_INVALID', 422, { code: 'ENTRY_CONVERSION_INVALID', message: 'The Workshop entry cannot use the requested representation' }],
    ['ENTRY_ORDER_INVALID', 422, { code: 'ENTRY_ORDER_INVALID', message: 'The Workshop entry ordering is invalid' }],
    ['RELATION_TARGET_UNAVAILABLE', 422, { code: 'RELATION_TARGET_UNAVAILABLE', message: 'A requested Workshop relation target is unavailable' }],
    ['STYLE_NOT_FOUND', 404, { code: 'STYLE_NOT_FOUND', message: 'The requested Workshop style does not exist' }],
    ['STYLE_PATH_CONFLICT', 409, { code: 'STYLE_PATH_CONFLICT', message: 'The requested Workshop style path is already in use' }],
    ['STYLE_ORDER_INVALID', 422, { code: 'STYLE_ORDER_INVALID', message: 'The Workshop style ordering is invalid' }],
    ['ASSET_NOT_FOUND', 404, { code: 'ASSET_NOT_FOUND', message: 'The requested Workshop draft asset does not exist' }],
    ['ASSET_PATH_CONFLICT', 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested Workshop draft asset path is already in use' }],
    ['ASSET_REFERENCE_PARSE_FAILED', 422, { code: 'ASSET_REFERENCE_PARSE_FAILED', message: 'The Workshop draft asset references could not be updated safely' }],
    ['AUTHORING_SECTION_TOO_LARGE', 413, { code: 'AUTHORING_SECTION_TOO_LARGE', message: 'The Workshop authoring section exceeds its content size limit' }],
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
    ['PACKAGE_NOT_FOUND', 404, { code: 'PACKAGE_NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['PACKAGE_RELEASE_NOT_FOUND', 409, { code: 'PACKAGE_RELEASE_NOT_FOUND', message: 'The Workshop package has no published release' }],
    ['PACKAGE_RELEASE_DATA_INVALID', 503, { code: 'PACKAGE_RELEASE_DATA_INVALID', message: 'The Workshop release data is temporarily unavailable' }],
    ['PACKAGE_WORKFLOW_ACTIVE', 409, { code: 'PACKAGE_WORKFLOW_ACTIVE', message: 'The Workshop package already has an active version workflow' }],
    ['PACKAGE_ALREADY_PUBLISHED', 409, { code: 'PACKAGE_ALREADY_PUBLISHED', message: 'A published Workshop package cannot be permanently deleted' }],
    ['PACKAGE_SLUG_CONFLICT', 409, { code: 'PACKAGE_SLUG_CONFLICT', message: 'The Workshop package slug is already in use' }],
    ['CREATE_REQUEST_CONFLICT', 409, { code: 'CREATE_REQUEST_CONFLICT', message: 'The Workshop creation request identity is already in use' }],
    ['PROFILE_USAGE_NOT_FOUND', 503, { code: 'PROFILE_USAGE_NOT_FOUND', message: 'The Workshop publisher usage data is temporarily unavailable' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopAuthoringHttpError(code, status), API_HEADERS, status, data, headers)
  ));

  it.each([
    ['domain DRAFT_NOT_FOUND', new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'private'), 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['domain DRAFT_NOT_EDITABLE', new WorkshopAuthoringError('DRAFT_NOT_EDITABLE', 'private'), 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['domain DRAFT_REVISION_CONFLICT', new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private'), 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['domain DRAFT_DATA_INVALID', new WorkshopAuthoringError('DRAFT_DATA_INVALID', 'private'), 503, { code: 'DRAFT_DATA_INVALID', message: 'The Workshop draft data is temporarily unavailable' }],
    ['domain ENTRY_NOT_FOUND', new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'private'), 404, { code: 'ENTRY_NOT_FOUND', message: 'The requested Workshop entry does not exist' }],
    ['domain ENTRY_IDENTITY_CHANGED', new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'private'), 409, { code: 'ENTRY_IDENTITY_CHANGED', message: 'A server-owned Workshop entry identity cannot be changed' }],
    ['domain ENTRY_CONVERSION_INVALID', new WorkshopAuthoringError('ENTRY_CONVERSION_INVALID', 'private'), 422, { code: 'ENTRY_CONVERSION_INVALID', message: 'The Workshop entry cannot use the requested representation' }],
    ['domain ENTRY_ORDER_INVALID', new WorkshopAuthoringError('ENTRY_ORDER_INVALID', 'private'), 422, { code: 'ENTRY_ORDER_INVALID', message: 'The Workshop entry ordering is invalid' }],
    ['domain RELATION_TARGET_UNAVAILABLE', new WorkshopAuthoringError('RELATION_TARGET_UNAVAILABLE', 'private'), 422, { code: 'RELATION_TARGET_UNAVAILABLE', message: 'A requested Workshop relation target is unavailable' }],
    ['domain STYLE_NOT_FOUND', new WorkshopAuthoringError('STYLE_NOT_FOUND', 'private'), 404, { code: 'STYLE_NOT_FOUND', message: 'The requested Workshop style does not exist' }],
    ['domain STYLE_PATH_CONFLICT', new WorkshopAuthoringError('STYLE_PATH_CONFLICT', 'private'), 409, { code: 'STYLE_PATH_CONFLICT', message: 'The requested Workshop style path is already in use' }],
    ['domain STYLE_ORDER_INVALID', new WorkshopAuthoringError('STYLE_ORDER_INVALID', 'private'), 422, { code: 'STYLE_ORDER_INVALID', message: 'The Workshop style ordering is invalid' }],
    ['domain ASSET_NOT_FOUND', new WorkshopAuthoringError('ASSET_NOT_FOUND', 'private'), 404, { code: 'ASSET_NOT_FOUND', message: 'The requested Workshop draft asset does not exist' }],
    ['domain ASSET_PATH_CONFLICT', new WorkshopAuthoringError('ASSET_PATH_CONFLICT', 'private'), 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested Workshop draft asset path is already in use' }],
    ['domain ASSET_REFERENCE_PARSE_FAILED', new WorkshopAuthoringError('ASSET_REFERENCE_PARSE_FAILED', 'private'), 422, { code: 'ASSET_REFERENCE_PARSE_FAILED', message: 'The Workshop draft asset references could not be updated safely' }],
    ['domain AUTHORING_SECTION_TOO_LARGE', new WorkshopAuthoringError('AUTHORING_SECTION_TOO_LARGE', 'private'), 413, { code: 'AUTHORING_SECTION_TOO_LARGE', message: 'The Workshop authoring section exceeds its content size limit' }],
    ['domain MUTABLE_DRAFT_QUOTA_EXCEEDED', new WorkshopAuthoringError('MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private'), 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
    ['domain PACKAGE_NOT_FOUND', new WorkshopAuthoringError('PACKAGE_NOT_FOUND', 'private'), 404, { code: 'PACKAGE_NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['domain PACKAGE_RELEASE_NOT_FOUND', new WorkshopAuthoringError('PACKAGE_RELEASE_NOT_FOUND', 'private'), 409, { code: 'PACKAGE_RELEASE_NOT_FOUND', message: 'The Workshop package has no published release' }],
    ['domain PACKAGE_RELEASE_DATA_INVALID', new WorkshopAuthoringError('PACKAGE_RELEASE_DATA_INVALID', 'private'), 503, { code: 'PACKAGE_RELEASE_DATA_INVALID', message: 'The Workshop release data is temporarily unavailable' }],
    ['domain PACKAGE_WORKFLOW_ACTIVE', new WorkshopAuthoringError('PACKAGE_WORKFLOW_ACTIVE', 'private'), 409, { code: 'PACKAGE_WORKFLOW_ACTIVE', message: 'The Workshop package already has an active version workflow' }],
    ['domain PACKAGE_ALREADY_PUBLISHED', new WorkshopAuthoringError('PACKAGE_ALREADY_PUBLISHED', 'private'), 409, { code: 'PACKAGE_ALREADY_PUBLISHED', message: 'A published Workshop package cannot be permanently deleted' }],
    ['domain PACKAGE_SLUG_CONFLICT', new WorkshopAuthoringError('PACKAGE_SLUG_CONFLICT', 'private'), 409, { code: 'PACKAGE_SLUG_CONFLICT', message: 'The Workshop package slug is already in use' }],
    ['domain CREATE_REQUEST_CONFLICT', new WorkshopAuthoringError('CREATE_REQUEST_CONFLICT', 'private'), 409, { code: 'CREATE_REQUEST_CONFLICT', message: 'The Workshop creation request identity is already in use' }],
    ['domain PROFILE_USAGE_NOT_FOUND', new WorkshopAuthoringError('PROFILE_USAGE_NOT_FOUND', 'private'), 503, { code: 'PROFILE_USAGE_NOT_FOUND', message: 'The Workshop publisher usage data is temporarily unavailable' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop authoring operation is not permitted' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop authoring operation is not permitted' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop authoring service is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopAuthoringHttpError(error), API_HEADERS, status, data, headers)
  ));
});

describe('draft assets errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop draft asset request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop draft asset request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop draft asset request media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop draft asset operation is not permitted' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop draft asset endpoint does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['DRAFT_NOT_FOUND', 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['DRAFT_NOT_EDITABLE', 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['DRAFT_REVISION_CONFLICT', 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['DRAFT_DATA_INVALID', 503, { code: 'DRAFT_DATA_INVALID', message: 'The Workshop draft data is temporarily unavailable' }],
    ['ENTRY_NOT_FOUND', 404, { code: 'ENTRY_NOT_FOUND', message: 'The requested Workshop entry does not exist' }],
    ['ENTRY_IDENTITY_CHANGED', 409, { code: 'ENTRY_IDENTITY_CHANGED', message: 'A server-owned Workshop entry identity cannot be changed' }],
    ['ENTRY_CONVERSION_INVALID', 422, { code: 'ENTRY_CONVERSION_INVALID', message: 'The Workshop entry cannot use the requested representation' }],
    ['ENTRY_ORDER_INVALID', 422, { code: 'ENTRY_ORDER_INVALID', message: 'The Workshop entry ordering is invalid' }],
    ['RELATION_TARGET_UNAVAILABLE', 422, { code: 'RELATION_TARGET_UNAVAILABLE', message: 'A requested Workshop relation target is unavailable' }],
    ['STYLE_NOT_FOUND', 404, { code: 'STYLE_NOT_FOUND', message: 'The requested Workshop style does not exist' }],
    ['STYLE_PATH_CONFLICT', 409, { code: 'STYLE_PATH_CONFLICT', message: 'The requested Workshop style path is already in use' }],
    ['STYLE_ORDER_INVALID', 422, { code: 'STYLE_ORDER_INVALID', message: 'The Workshop style ordering is invalid' }],
    ['ASSET_NOT_FOUND', 404, { code: 'ASSET_NOT_FOUND', message: 'The requested Workshop draft asset does not exist' }],
    ['ASSET_PATH_CONFLICT', 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested Workshop draft asset path is already in use' }],
    ['ASSET_REFERENCE_PARSE_FAILED', 422, { code: 'ASSET_REFERENCE_PARSE_FAILED', message: 'The Workshop draft asset references could not be updated safely' }],
    ['AUTHORING_SECTION_TOO_LARGE', 413, { code: 'AUTHORING_SECTION_TOO_LARGE', message: 'The Workshop authoring section exceeds its content size limit' }],
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
    ['PACKAGE_NOT_FOUND', 404, { code: 'PACKAGE_NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['PACKAGE_RELEASE_NOT_FOUND', 409, { code: 'PACKAGE_RELEASE_NOT_FOUND', message: 'The Workshop package has no published release' }],
    ['PACKAGE_RELEASE_DATA_INVALID', 503, { code: 'PACKAGE_RELEASE_DATA_INVALID', message: 'The Workshop release data is temporarily unavailable' }],
    ['PACKAGE_WORKFLOW_ACTIVE', 409, { code: 'PACKAGE_WORKFLOW_ACTIVE', message: 'The Workshop package already has an active version workflow' }],
    ['PACKAGE_ALREADY_PUBLISHED', 409, { code: 'PACKAGE_ALREADY_PUBLISHED', message: 'A published Workshop package cannot be permanently deleted' }],
    ['PACKAGE_SLUG_CONFLICT', 409, { code: 'PACKAGE_SLUG_CONFLICT', message: 'The Workshop package slug is already in use' }],
    ['CREATE_REQUEST_CONFLICT', 409, { code: 'CREATE_REQUEST_CONFLICT', message: 'The Workshop creation request identity is already in use' }],
    ['PROFILE_USAGE_NOT_FOUND', 503, { code: 'PROFILE_USAGE_NOT_FOUND', message: 'The Workshop publisher usage data is temporarily unavailable' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopDraftAssetError(code, status), API_HEADERS, status, data, headers)
  ));

  it.each([
    ['domain DRAFT_NOT_FOUND', new WorkshopAuthoringError('DRAFT_NOT_FOUND', 'private'), 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['domain DRAFT_NOT_EDITABLE', new WorkshopAuthoringError('DRAFT_NOT_EDITABLE', 'private'), 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['domain DRAFT_REVISION_CONFLICT', new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private'), 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['domain DRAFT_DATA_INVALID', new WorkshopAuthoringError('DRAFT_DATA_INVALID', 'private'), 503, { code: 'DRAFT_DATA_INVALID', message: 'The Workshop draft data is temporarily unavailable' }],
    ['domain ENTRY_NOT_FOUND', new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'private'), 404, { code: 'ENTRY_NOT_FOUND', message: 'The requested Workshop entry does not exist' }],
    ['domain ENTRY_IDENTITY_CHANGED', new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'private'), 409, { code: 'ENTRY_IDENTITY_CHANGED', message: 'A server-owned Workshop entry identity cannot be changed' }],
    ['domain ENTRY_CONVERSION_INVALID', new WorkshopAuthoringError('ENTRY_CONVERSION_INVALID', 'private'), 422, { code: 'ENTRY_CONVERSION_INVALID', message: 'The Workshop entry cannot use the requested representation' }],
    ['domain ENTRY_ORDER_INVALID', new WorkshopAuthoringError('ENTRY_ORDER_INVALID', 'private'), 422, { code: 'ENTRY_ORDER_INVALID', message: 'The Workshop entry ordering is invalid' }],
    ['domain RELATION_TARGET_UNAVAILABLE', new WorkshopAuthoringError('RELATION_TARGET_UNAVAILABLE', 'private'), 422, { code: 'RELATION_TARGET_UNAVAILABLE', message: 'A requested Workshop relation target is unavailable' }],
    ['domain STYLE_NOT_FOUND', new WorkshopAuthoringError('STYLE_NOT_FOUND', 'private'), 404, { code: 'STYLE_NOT_FOUND', message: 'The requested Workshop style does not exist' }],
    ['domain STYLE_PATH_CONFLICT', new WorkshopAuthoringError('STYLE_PATH_CONFLICT', 'private'), 409, { code: 'STYLE_PATH_CONFLICT', message: 'The requested Workshop style path is already in use' }],
    ['domain STYLE_ORDER_INVALID', new WorkshopAuthoringError('STYLE_ORDER_INVALID', 'private'), 422, { code: 'STYLE_ORDER_INVALID', message: 'The Workshop style ordering is invalid' }],
    ['domain ASSET_NOT_FOUND', new WorkshopAuthoringError('ASSET_NOT_FOUND', 'private'), 404, { code: 'ASSET_NOT_FOUND', message: 'The requested Workshop draft asset does not exist' }],
    ['domain ASSET_PATH_CONFLICT', new WorkshopAuthoringError('ASSET_PATH_CONFLICT', 'private'), 409, { code: 'ASSET_PATH_CONFLICT', message: 'The requested Workshop draft asset path is already in use' }],
    ['domain ASSET_REFERENCE_PARSE_FAILED', new WorkshopAuthoringError('ASSET_REFERENCE_PARSE_FAILED', 'private'), 422, { code: 'ASSET_REFERENCE_PARSE_FAILED', message: 'The Workshop draft asset references could not be updated safely' }],
    ['domain AUTHORING_SECTION_TOO_LARGE', new WorkshopAuthoringError('AUTHORING_SECTION_TOO_LARGE', 'private'), 413, { code: 'AUTHORING_SECTION_TOO_LARGE', message: 'The Workshop authoring section exceeds its content size limit' }],
    ['domain MUTABLE_DRAFT_QUOTA_EXCEEDED', new WorkshopAuthoringError('MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private'), 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
    ['domain PACKAGE_NOT_FOUND', new WorkshopAuthoringError('PACKAGE_NOT_FOUND', 'private'), 404, { code: 'PACKAGE_NOT_FOUND', message: 'The requested Workshop package does not exist' }],
    ['domain PACKAGE_RELEASE_NOT_FOUND', new WorkshopAuthoringError('PACKAGE_RELEASE_NOT_FOUND', 'private'), 409, { code: 'PACKAGE_RELEASE_NOT_FOUND', message: 'The Workshop package has no published release' }],
    ['domain PACKAGE_RELEASE_DATA_INVALID', new WorkshopAuthoringError('PACKAGE_RELEASE_DATA_INVALID', 'private'), 503, { code: 'PACKAGE_RELEASE_DATA_INVALID', message: 'The Workshop release data is temporarily unavailable' }],
    ['domain PACKAGE_WORKFLOW_ACTIVE', new WorkshopAuthoringError('PACKAGE_WORKFLOW_ACTIVE', 'private'), 409, { code: 'PACKAGE_WORKFLOW_ACTIVE', message: 'The Workshop package already has an active version workflow' }],
    ['domain PACKAGE_ALREADY_PUBLISHED', new WorkshopAuthoringError('PACKAGE_ALREADY_PUBLISHED', 'private'), 409, { code: 'PACKAGE_ALREADY_PUBLISHED', message: 'A published Workshop package cannot be permanently deleted' }],
    ['domain PACKAGE_SLUG_CONFLICT', new WorkshopAuthoringError('PACKAGE_SLUG_CONFLICT', 'private'), 409, { code: 'PACKAGE_SLUG_CONFLICT', message: 'The Workshop package slug is already in use' }],
    ['domain CREATE_REQUEST_CONFLICT', new WorkshopAuthoringError('CREATE_REQUEST_CONFLICT', 'private'), 409, { code: 'CREATE_REQUEST_CONFLICT', message: 'The Workshop creation request identity is already in use' }],
    ['domain PROFILE_USAGE_NOT_FOUND', new WorkshopAuthoringError('PROFILE_USAGE_NOT_FOUND', 'private'), 503, { code: 'PROFILE_USAGE_NOT_FOUND', message: 'The Workshop publisher usage data is temporarily unavailable' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop draft asset operation is not permitted' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop draft asset operation is not permitted' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop draft asset service is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopDraftAssetError(error), API_HEADERS, status, data, headers)
  ));
});

describe('registry errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop Registry request is invalid' }],
    ['UNAUTHORIZED', 401, { code: 'UNAUTHORIZED', message: 'A valid DaoYuan session is required' }],
    ['RATE_LIMITED', 429, { code: 'RATE_LIMITED', message: 'The Workshop Registry request rate is limited' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop Registry resource does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopRegistryHttpError(code), API_HEADERS, status, data, headers)
  ));

  it('merges caller headers', () => (
    expectEnvelope(workshopRegistryHttpError('INVALID_REQUEST', { 'Retry-After': '7' }), API_HEADERS, 400, { code: 'INVALID_REQUEST', message: 'The Workshop Registry request is invalid' }, { 'retry-after': '7' })
  ));

  it.each([
    ['domain INVALID_CURSOR', coded('INVALID_CURSOR'), 400, { code: 'INVALID_REQUEST', message: 'The Workshop Registry request is invalid' }],
    ['domain CURSOR_QUERY_MISMATCH', coded('CURSOR_QUERY_MISMATCH'), 400, { code: 'INVALID_REQUEST', message: 'The Workshop Registry request is invalid' }],
    ['domain PACKAGE_NOT_FOUND', coded('PACKAGE_NOT_FOUND'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop Registry resource does not exist' }],
    ['domain RELEASE_NOT_FOUND', coded('RELEASE_NOT_FOUND'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop Registry resource does not exist' }],
    ['domain PUBLISHER_NOT_FOUND', coded('PUBLISHER_NOT_FOUND'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop Registry resource does not exist' }],
    ['domain REGISTRY_UNAVAILABLE', coded('REGISTRY_UNAVAILABLE'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop Registry is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopRegistryHttpError(error), API_HEADERS, status, data, headers)
  ));
});

describe('review errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop review request is invalid', outcomeUnknown: false }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop review request is too large', outcomeUnknown: false }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop review request media type is not supported', outcomeUnknown: false }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required', outcomeUnknown: false }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop review operation is not permitted', outcomeUnknown: false }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop review endpoint does not exist', outcomeUnknown: false }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['SUBMISSION_NOT_FOUND', 404, { code: 'SUBMISSION_NOT_FOUND', message: 'The requested Workshop submission does not exist', outcomeUnknown: false }],
    ['SUBMISSION_NOT_REVIEWABLE', 409, { code: 'SUBMISSION_NOT_REVIEWABLE', message: 'The Workshop submission is not reviewable', outcomeUnknown: false }],
    ['SUBMISSION_ALREADY_DECIDED', 409, { code: 'SUBMISSION_ALREADY_DECIDED', message: 'The Workshop submission already has a different decision', outcomeUnknown: false }],
    ['SUBMISSION_SNAPSHOT_CONFLICT', 409, { code: 'SUBMISSION_SNAPSHOT_CONFLICT', message: 'The Workshop submission snapshot has changed', outcomeUnknown: false }],
    ['REVIEW_FORBIDDEN', 403, { code: 'REVIEW_FORBIDDEN', message: 'The Workshop review operation is not permitted', outcomeUnknown: false }],
    ['REVIEW_OWNER_INELIGIBLE', 409, { code: 'REVIEW_OWNER_INELIGIBLE', message: 'The Workshop MOD owner is not currently eligible to publish', outcomeUnknown: false }],
    ['REVIEW_DEPENDENCY_INVALID', 422, { code: 'REVIEW_DEPENDENCY_INVALID', message: 'The Workshop submission dependencies are no longer publishable', outcomeUnknown: false }],
    ['REVIEW_FEEDBACK_LOCATOR_INVALID', 422, { code: 'REVIEW_FEEDBACK_LOCATOR_INVALID', message: 'The Workshop review feedback does not target submitted content', outcomeUnknown: false }],
    ['REVIEW_REVISION_CONFLICT', 409, { code: 'REVIEW_REVISION_CONFLICT', message: 'A revision already exists for this Workshop submission', outcomeUnknown: false }],
    ['REVIEW_DATA_INTEGRITY_FAILED', 503, { code: 'REVIEW_DATA_INTEGRITY_FAILED', message: 'The Workshop review data is temporarily unavailable', outcomeUnknown: false }],
    ['REVIEW_INFRASTRUCTURE_FAILED', 503, { code: 'REVIEW_INFRASTRUCTURE_FAILED', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopReviewHttpError(code), API_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status and outcome flag', () => (
    expectEnvelope(workshopReviewHttpError('INVALID_REQUEST', 418, true), API_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'The Workshop review request is invalid', outcomeUnknown: true })
  ));

  it.each([
    ['domain SUBMISSION_NOT_FOUND', new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'private'), 404, { code: 'SUBMISSION_NOT_FOUND', message: 'The requested Workshop submission does not exist', outcomeUnknown: false }],
    ['domain SUBMISSION_NOT_REVIEWABLE', new WorkshopReviewError('SUBMISSION_NOT_REVIEWABLE', 'private'), 409, { code: 'SUBMISSION_NOT_REVIEWABLE', message: 'The Workshop submission is not reviewable', outcomeUnknown: false }],
    ['domain SUBMISSION_ALREADY_DECIDED', new WorkshopReviewError('SUBMISSION_ALREADY_DECIDED', 'private'), 409, { code: 'SUBMISSION_ALREADY_DECIDED', message: 'The Workshop submission already has a different decision', outcomeUnknown: false }],
    ['domain SUBMISSION_SNAPSHOT_CONFLICT', new WorkshopReviewError('SUBMISSION_SNAPSHOT_CONFLICT', 'private'), 409, { code: 'SUBMISSION_SNAPSHOT_CONFLICT', message: 'The Workshop submission snapshot has changed', outcomeUnknown: false }],
    ['domain REVIEW_FORBIDDEN', new WorkshopReviewError('REVIEW_FORBIDDEN', 'private'), 403, { code: 'REVIEW_FORBIDDEN', message: 'The Workshop review operation is not permitted', outcomeUnknown: false }],
    ['domain REVIEW_OWNER_INELIGIBLE', new WorkshopReviewError('REVIEW_OWNER_INELIGIBLE', 'private'), 409, { code: 'REVIEW_OWNER_INELIGIBLE', message: 'The Workshop MOD owner is not currently eligible to publish', outcomeUnknown: false }],
    ['domain REVIEW_DEPENDENCY_INVALID', new WorkshopReviewError('REVIEW_DEPENDENCY_INVALID', 'private'), 422, { code: 'REVIEW_DEPENDENCY_INVALID', message: 'The Workshop submission dependencies are no longer publishable', outcomeUnknown: false }],
    ['domain REVIEW_FEEDBACK_LOCATOR_INVALID', new WorkshopReviewError('REVIEW_FEEDBACK_LOCATOR_INVALID', 'private'), 422, { code: 'REVIEW_FEEDBACK_LOCATOR_INVALID', message: 'The Workshop review feedback does not target submitted content', outcomeUnknown: false }],
    ['domain REVIEW_REVISION_CONFLICT', new WorkshopReviewError('REVIEW_REVISION_CONFLICT', 'private'), 409, { code: 'REVIEW_REVISION_CONFLICT', message: 'A revision already exists for this Workshop submission', outcomeUnknown: false }],
    ['domain REVIEW_DATA_INTEGRITY_FAILED', new WorkshopReviewError('REVIEW_DATA_INTEGRITY_FAILED', 'private'), 503, { code: 'REVIEW_DATA_INTEGRITY_FAILED', message: 'The Workshop review data is temporarily unavailable', outcomeUnknown: false }],
    ['domain REVIEW_INFRASTRUCTURE_FAILED', new WorkshopReviewError('REVIEW_INFRASTRUCTURE_FAILED', 'private'), 503, { code: 'REVIEW_INFRASTRUCTURE_FAILED', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required', outcomeUnknown: false }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop review operation is not permitted', outcomeUnknown: false }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop review operation is not permitted', outcomeUnknown: false }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: false }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop review service is temporarily unavailable', outcomeUnknown: true }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopReviewHttpError(error), API_HEADERS, status, data, headers)
  ));
});

describe('publications errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop publication request is invalid', outcomeUnknown: false }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop publication request is too large', outcomeUnknown: false }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop publication request media type is not supported', outcomeUnknown: false }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required', outcomeUnknown: false }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop publication operation is not permitted', outcomeUnknown: false }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop publication does not exist', outcomeUnknown: false }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['PUBLICATION_NOT_RETRYABLE', 409, { code: 'PUBLICATION_NOT_RETRYABLE', message: 'The Workshop publication cannot be retried', outcomeUnknown: false }],
    ['PUBLICATION_CONFLICT', 409, { code: 'PUBLICATION_CONFLICT', message: 'The Workshop publication state has changed', outcomeUnknown: false }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopPublicationHttpError(code), API_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status and outcome flag', () => (
    expectEnvelope(workshopPublicationHttpError('INVALID_REQUEST', 418, true), API_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'The Workshop publication request is invalid', outcomeUnknown: true })
  ));

  it.each([
    ['domain PUBLICATION_NOT_FOUND', coded('PUBLICATION_NOT_FOUND'), 404, { code: 'NOT_FOUND', message: 'The requested Workshop publication does not exist', outcomeUnknown: false }],
    ['domain PUBLICATION_STATE_CONFLICT', coded('PUBLICATION_STATE_CONFLICT'), 409, { code: 'PUBLICATION_NOT_RETRYABLE', message: 'The Workshop publication cannot be retried', outcomeUnknown: false }],
    ['domain PUBLICATION_FENCE_LOST', coded('PUBLICATION_FENCE_LOST'), 409, { code: 'PUBLICATION_CONFLICT', message: 'The Workshop publication state has changed', outcomeUnknown: false }],
    ['domain OTHER', coded('OTHER'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required', outcomeUnknown: false }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop publication operation is not permitted', outcomeUnknown: false }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop publication operation is not permitted', outcomeUnknown: false }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: false }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop publication service is temporarily unavailable', outcomeUnknown: true }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopPublicationHttpError(error), API_HEADERS, status, data, headers)
  ));
});

describe('validation errors', () => {
  it.each([
    ['INVALID_REQUEST', 400, { code: 'INVALID_REQUEST', message: 'The Workshop validation request is invalid' }],
    ['PAYLOAD_TOO_LARGE', 413, { code: 'PAYLOAD_TOO_LARGE', message: 'The Workshop validation request is too large' }],
    ['UNSUPPORTED_MEDIA_TYPE', 415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'The Workshop validation request media type is not supported' }],
    ['AUTHENTICATION_REQUIRED', 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['FORBIDDEN', 403, { code: 'FORBIDDEN', message: 'The Workshop validation operation is not permitted' }],
    ['NOT_FOUND', 404, { code: 'NOT_FOUND', message: 'The requested Workshop validation endpoint does not exist' }],
    ['SERVICE_UNAVAILABLE', 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['DRAFT_NOT_FOUND', 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['DRAFT_NOT_EDITABLE', 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['DRAFT_REVISION_CONFLICT', 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['VALIDATION_RUN_NOT_FOUND', 404, { code: 'VALIDATION_RUN_NOT_FOUND', message: 'The requested Workshop validation run does not exist' }],
    ['SOURCE_BINDING_INVALID', 422, { code: 'SOURCE_BINDING_INVALID', message: 'The Workshop draft contains an invalid asset source' }],
    ['INHERITED_SOURCE_UNAVAILABLE', 409, { code: 'INHERITED_SOURCE_UNAVAILABLE', message: 'An inherited Workshop asset is no longer available' }],
    ['CATALOG_SNAPSHOT_FAILED', 503, { code: 'CATALOG_SNAPSHOT_FAILED', message: 'The trusted Workshop catalog is temporarily unavailable' }],
    ['VALIDATION_INFRASTRUCTURE_FAILED', 503, { code: 'VALIDATION_INFRASTRUCTURE_FAILED', message: 'The Workshop validation run could not be completed' }],
    ['VALIDATION_RATE_LIMITED', 429, { code: 'VALIDATION_RATE_LIMITED', message: 'Workshop validation requests are too frequent' }],
    ['VALIDATION_CAPACITY_EXCEEDED', 429, { code: 'VALIDATION_CAPACITY_EXCEEDED', message: 'Too many Workshop validation runs are queued or running' }],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 409, { code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', message: 'The Workshop editable draft validation snapshot quota would be exceeded' }],
    ['VALIDATION_BLOCKED', 422, { code: 'VALIDATION_BLOCKED', message: 'The Workshop draft does not pass the submission gate' }],
    ['VALIDATION_RUN_STALE', 409, { code: 'VALIDATION_RUN_STALE', message: 'The Workshop validation run is no longer current' }],
    ['SUBMISSION_CONFLICT', 409, { code: 'SUBMISSION_CONFLICT', message: 'The Workshop draft cannot be submitted in its current state' }],
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
  ] as const)('renders %s', (code, status, data, headers?: Readonly<Record<string, string>>) => (
    expectEnvelope(workshopValidationHttpError(code), API_HEADERS, status, data, headers)
  ));

  it('keeps an explicit status', () => (
    expectEnvelope(workshopValidationHttpError('INVALID_REQUEST', 418), API_HEADERS, 418, { code: 'INVALID_REQUEST', message: 'The Workshop validation request is invalid' })
  ));

  it.each([
    ['domain DRAFT_NOT_FOUND', new WorkshopValidationError('DRAFT_NOT_FOUND', 'private'), 404, { code: 'DRAFT_NOT_FOUND', message: 'The requested Workshop draft does not exist' }],
    ['domain DRAFT_NOT_EDITABLE', new WorkshopValidationError('DRAFT_NOT_EDITABLE', 'private'), 409, { code: 'DRAFT_NOT_EDITABLE', message: 'The requested Workshop draft is not editable' }],
    ['domain DRAFT_REVISION_CONFLICT', new WorkshopValidationError('DRAFT_REVISION_CONFLICT', 'private'), 409, { code: 'DRAFT_REVISION_CONFLICT', message: 'The Workshop draft revision is stale' }],
    ['domain VALIDATION_RUN_NOT_FOUND', new WorkshopValidationError('VALIDATION_RUN_NOT_FOUND', 'private'), 404, { code: 'VALIDATION_RUN_NOT_FOUND', message: 'The requested Workshop validation run does not exist' }],
    ['domain SOURCE_BINDING_INVALID', new WorkshopValidationError('SOURCE_BINDING_INVALID', 'private'), 422, { code: 'SOURCE_BINDING_INVALID', message: 'The Workshop draft contains an invalid asset source' }],
    ['domain INHERITED_SOURCE_UNAVAILABLE', new WorkshopValidationError('INHERITED_SOURCE_UNAVAILABLE', 'private'), 409, { code: 'INHERITED_SOURCE_UNAVAILABLE', message: 'An inherited Workshop asset is no longer available' }],
    ['domain CATALOG_SNAPSHOT_FAILED', new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED', 'private'), 503, { code: 'CATALOG_SNAPSHOT_FAILED', message: 'The trusted Workshop catalog is temporarily unavailable' }],
    ['domain VALIDATION_INFRASTRUCTURE_FAILED', new WorkshopValidationError('VALIDATION_INFRASTRUCTURE_FAILED', 'private'), 503, { code: 'VALIDATION_INFRASTRUCTURE_FAILED', message: 'The Workshop validation run could not be completed' }],
    ['domain VALIDATION_RATE_LIMITED', new WorkshopValidationError('VALIDATION_RATE_LIMITED', 'private'), 429, { code: 'VALIDATION_RATE_LIMITED', message: 'Workshop validation requests are too frequent' }],
    ['domain VALIDATION_CAPACITY_EXCEEDED', new WorkshopValidationError('VALIDATION_CAPACITY_EXCEEDED', 'private'), 429, { code: 'VALIDATION_CAPACITY_EXCEEDED', message: 'Too many Workshop validation runs are queued or running' }],
    ['domain VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', new WorkshopValidationError('VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 'private'), 409, { code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', message: 'The Workshop editable draft validation snapshot quota would be exceeded' }],
    ['domain VALIDATION_BLOCKED', new WorkshopValidationError('VALIDATION_BLOCKED', 'private'), 422, { code: 'VALIDATION_BLOCKED', message: 'The Workshop draft does not pass the submission gate' }],
    ['domain VALIDATION_RUN_STALE', new WorkshopValidationError('VALIDATION_RUN_STALE', 'private'), 409, { code: 'VALIDATION_RUN_STALE', message: 'The Workshop validation run is no longer current' }],
    ['domain SUBMISSION_CONFLICT', new WorkshopValidationError('SUBMISSION_CONFLICT', 'private'), 409, { code: 'SUBMISSION_CONFLICT', message: 'The Workshop draft cannot be submitted in its current state' }],
    ['domain MUTABLE_DRAFT_QUOTA_EXCEEDED', new WorkshopValidationError('MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private'), 413, { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', message: 'The Workshop unpublished content quota would be exceeded' }],
    ['admission VALIDATION_RATE_LIMITED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_RATE_LIMITED'), 429, { code: 'VALIDATION_RATE_LIMITED', message: 'Workshop validation requests are too frequent' }, { 'retry-after': '3' }],
    ['admission VALIDATION_CAPACITY_EXCEEDED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_CAPACITY_EXCEEDED'), 429, { code: 'VALIDATION_CAPACITY_EXCEEDED', message: 'Too many Workshop validation runs are queued or running' }, { 'retry-after': '3' }],
    ['admission VALIDATION_INFRASTRUCTURE_FAILED', new WorkshopValidationAdmissionError(2.5, 'VALIDATION_INFRASTRUCTURE_FAILED'), 429, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }, { 'retry-after': '3' }],
    ['identity AUTHENTICATION_REQUIRED', new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private'), 401, { code: 'AUTHENTICATION_REQUIRED', message: 'A verified Discord session is required' }],
    ['identity PROFILE_BANNED', new WorkshopIdentityError('PROFILE_BANNED', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop validation operation is not permitted' }],
    ['identity FORBIDDEN', new WorkshopIdentityError('FORBIDDEN', 'private'), 403, { code: 'FORBIDDEN', message: 'The Workshop validation operation is not permitted' }],
    ['identity IDENTITY_CONFLICT', new WorkshopIdentityError('IDENTITY_CONFLICT', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['identity PUBLISHER_ID_COLLISION', new WorkshopIdentityError('PUBLISHER_ID_COLLISION', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['identity PROFILE_USAGE_MISSING', new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['identity TARGET_PROFILE_NOT_FOUND', new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['identity BOOTSTRAP_ALREADY_COMPLETED', new WorkshopIdentityError('BOOTSTRAP_ALREADY_COMPLETED', 'private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['unknown', new Error('private'), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
    ['outcome-unknown', new WorkshopMutationOutcomeUnknownError(new Error('private')), 503, { code: 'SERVICE_UNAVAILABLE', message: 'The Workshop validation service is temporarily unavailable' }],
  ] as const)('projects %s', (_label, error, status, data, headers?: Readonly<Record<string, string>>) => (
    expectOutcome(projectWorkshopValidationHttpError(error), API_HEADERS, status, data, headers)
  ));
});
