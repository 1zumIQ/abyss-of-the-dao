import type { WorkshopCryptoFailureReason } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

/** Shared recovery guidance for directory and installation verification. */
export function presentWorkshopCryptoFailure(reason: WorkshopCryptoFailureReason) {
  if (reason === 'CRYPTO_OPERATION_FAILED') {
    return {
      title: 'Security verification could not be completed',
      description: 'Security verification failed. Retry; if it still fails, include the diagnostic details in your report.',
      retryable: true,
    } as const;
  }
  return {
    title: 'This browser does not support the required security verification',
    description: 'Update your browser and retry. If using an in-app browser, try an up-to-date standalone browser. If it is already current, check that the connection uses HTTPS.',
    retryable: false,
  } as const;
}
