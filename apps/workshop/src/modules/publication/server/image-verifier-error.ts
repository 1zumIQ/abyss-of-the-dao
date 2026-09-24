import 'server-only';

import type { WorkshopImageProviderFailureReason } from '@/modules/assets/domain';

export type PublicationImageVerificationSite = 'source' | 'readback';
export type PublicationImageProviderPhase =
  `${PublicationImageVerificationSite}_${'main' | 'lqip'}_${'info' | 'output' | 'stream'}`;
export type PublicationImageProviderReason = WorkshopImageProviderFailureReason
  | 'provider_decode_mismatch'
  | 'provider_output_mismatch'
  | 'provider_output_limit';

export class PublicationImageVerificationError extends Error {
  readonly code = 'PUBLICATION_IMAGE_INTEGRITY_FAILED';

  constructor(options?: ErrorOptions) {
    super('Publication image bytes do not match their frozen normalized identity', options);
    this.name = 'PublicationImageVerificationError';
  }
}

export class PublicationImageProviderError extends Error {
  readonly code = 'PUBLICATION_IMAGE_PROVIDER_FAILED';

  constructor(
    readonly phase: PublicationImageProviderPhase,
    readonly reason: PublicationImageProviderReason,
    options?: ErrorOptions,
  ) {
    super('Publication image provider could not verify frozen bytes', options);
    this.name = 'PublicationImageProviderError';
  }
}
