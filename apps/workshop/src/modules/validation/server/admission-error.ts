import 'server-only';

import { WorkshopValidationError } from '@/modules/validation/domain';

export class WorkshopValidationAdmissionError extends WorkshopValidationError {
  constructor(
    readonly retryAfterSeconds: number,
    code:
      | 'VALIDATION_RATE_LIMITED'
      | 'VALIDATION_CAPACITY_EXCEEDED'
      | 'VALIDATION_INFRASTRUCTURE_FAILED' = 'VALIDATION_INFRASTRUCTURE_FAILED',
    options?: ErrorOptions,
  ) {
    super(
      code,
      'Workshop validation admission is temporarily limited',
      options,
    );
    this.name = 'WorkshopValidationAdmissionError';
  }
}
