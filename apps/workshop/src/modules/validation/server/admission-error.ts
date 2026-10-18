import 'server-only';

import { WorkshopValidationError } from '@/modules/validation/domain';

export class WorkshopValidationAdmissionError extends WorkshopValidationError {
  constructor(readonly retryAfterSeconds: number) {
    super(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation admission is temporarily limited',
    );
    this.name = 'WorkshopValidationAdmissionError';
  }
}
