import 'server-only';

export class PublicationArtifactInputError extends Error {
  readonly _tag = 'PublicationArtifactInputError';
  readonly code = 'PUBLICATION_ARTIFACT_INPUT_INVALID';

  constructor(options?: ErrorOptions) {
    super('Frozen publication artifact inputs are inconsistent', options);
    this.name = 'PublicationArtifactInputError';
  }
}
