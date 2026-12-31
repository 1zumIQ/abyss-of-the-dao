'use client';

import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import type { WorkshopRegistryFailureCategory } from '@daoyuan/registry/action-slots';
import { registryMessages } from '@daoyuan/registry/messages';

type WorkshopRegistryFailurePresentation = Readonly<{
  category: WorkshopRegistryFailureCategory;
  title: string;
  description: string;
}>;

type RegistryMessageKey = keyof typeof registryMessages.en;

const FAILURE_MESSAGE_KEYS = {
  compatibility: {
    title: 'registryVerificationUnsupportedTitle',
    description: 'registryVerificationUnsupportedDescription',
  },
  runtime: {
    title: 'registryVerificationFailedTitle',
    description: 'registryVerificationFailedDescription',
  },
  connectivity: {
    title: 'cannot_connect_to_the_public_directory',
    description: 'the_directory_service_or_network_is_temporarily_unavailable_retry_late',
  },
  freshness: {
    title: 'public_directory_version_temporarily_unavailable',
    description: 'the_current_directory_expired_or_is_temporarily_unavailable_reload_it_',
  },
  integrity: {
    title: 'public_directory_content_validation_failed',
    description: 'directory_content_is_incomplete_or_does_not_match_the_signed_version_r',
  },
  trust: {
    title: 'public_directory_security_validation_failed',
    description: 'the_directory_source_cannot_be_verified_retry_later_and_report_persist',
  },
  unknown: {
    title: 'public_directory_temporarily_unavailable',
    description: 'the_directory_status_cannot_be_verified_retry_later_refreshing_the_pag',
  },
} as const satisfies Record<WorkshopRegistryFailureCategory, Readonly<{
  title: RegistryMessageKey;
  description: RegistryMessageKey;
}>>;

export function presentWorkshopRegistryFailure(
  reason: WorkshopRegistrySnapshotFailureReason | null,
  locale: Locale = DEFAULT_LOCALE,
): WorkshopRegistryFailurePresentation {
  switch (reason) {
    case 'CRYPTO_UNAVAILABLE':
    case 'CRYPTO_ALGORITHM_UNSUPPORTED':
      return presentWorkshopRegistryFailureCategory('compatibility', locale);
    case 'CRYPTO_OPERATION_FAILED':
      return presentWorkshopRegistryFailureCategory('runtime', locale);
    case 'DESCRIPTOR_SOURCE_UNAVAILABLE':
    case 'INDEX_SOURCE_UNAVAILABLE':
    // The connection dropped mid-body: nothing is known to be wrong with the content.
    case 'DESCRIPTOR_TRANSFER_INTERRUPTED':
    case 'INDEX_TRANSFER_INTERRUPTED':
      return presentWorkshopRegistryFailureCategory('connectivity', locale);
    case 'DESCRIPTOR_EXPIRED':
      return presentWorkshopRegistryFailureCategory('freshness', locale);
    case 'DESCRIPTOR_NOT_YET_VALID':
      // A descriptor is signed when it is published, so only a device clock
      // behind the signer rejects it, and reloading alone cannot help (#1201).
      return {
        category: 'freshness',
        title: translate(registryMessages, locale, 'registryClockBehindTitle'),
        description: translate(registryMessages, locale, 'registryClockBehindDescription'),
      };
    case 'DESCRIPTOR_RESPONSE_INVALID':
    case 'INDEX_RESPONSE_INVALID':
    case 'INDEX_INTEGRITY_INVALID':
      return presentWorkshopRegistryFailureCategory('integrity', locale);
    case 'BUILD_TRUST_INVALID':
    case 'DESCRIPTOR_KEY_UNTRUSTED':
    case 'DESCRIPTOR_SIGNATURE_INVALID':
    case 'DESCRIPTOR_TRUST_MISMATCH':
      return presentWorkshopRegistryFailureCategory('trust', locale);
    case 'SNAPSHOT_ABORTED':
    case 'UNKNOWN':
    case null:
    default:
      return presentWorkshopRegistryFailureCategory('unknown', locale);
  }
}

export function presentWorkshopRegistryFailureCategory(
  category: WorkshopRegistryFailureCategory,
  locale: Locale = DEFAULT_LOCALE,
): WorkshopRegistryFailurePresentation {
  const keys = FAILURE_MESSAGE_KEYS[category];
  return {
    category,
    title: translate(registryMessages, locale, keys.title),
    description: translate(registryMessages, locale, keys.description),
  };
}
