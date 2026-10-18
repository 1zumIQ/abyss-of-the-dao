import 'server-only';

export class PublicationImageVerificationError extends Error {
  readonly code = 'PUBLICATION_IMAGE_INTEGRITY_FAILED';

  constructor(options?: ErrorOptions) {
    super('Publication image bytes do not match their frozen normalized identity', options);
    this.name = 'PublicationImageVerificationError';
  }
}
