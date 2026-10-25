import 'server-only';

import type {
  RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/snapshot';

export type HistoryAdoptionEnvironment =
  | 'preview'
  | 'production';

/**
 * Fully authenticated, immutable provider facts that may be adopted into a
 * freshly rebuilt Registry database. Callers cannot use this shape to import a
 * release closure: the source adapter issues it only for an empty Index.
 */
export type HistoryAdoptionObject = Readonly<{
    pathname: string;
    sha256: string;
    byteLength: number;
    canonicalJson: string;
    url: string;
    etag: string;
    uploadedAt: Date;
}>;

export type HistoryAdoptionCandidate = Readonly<{
  environment: HistoryAdoptionEnvironment;
  trustDomain: HistoryAdoptionEnvironment;
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorCanonicalJson: string;
  descriptorHash: string;
  currentEtag: string;
  currentUploadedAt: Date;
  index: HistoryAdoptionObject;
  openingDirectory: HistoryAdoptionObject | null;
  idempotencyKey: string;
  sourceEnvelope: unknown;
  sourceHash: string;
}>;

type HistoryAdoptionResult = Readonly<{
  environment: HistoryAdoptionEnvironment;
  generation: string;
  changed: boolean;
}>;

export type HistoryAdoptionSource = Readonly<{
  readAuthenticatedEmptyCurrent(): Promise<
    HistoryAdoptionCandidate
  >;
}>;

export type HistoryAdoptionPersistence = Readonly<{
  inspect(
    candidate: HistoryAdoptionCandidate,
  ): Promise<'adoptable' | 'unchanged'>;
  apply(
    candidate: HistoryAdoptionCandidate,
    recheckFence: () => Promise<void>,
  ): Promise<boolean>;
}>;

type HistoryAdoptionErrorCode =
  | 'REGISTRY_HISTORY_SOURCE_INVALID'
  | 'REGISTRY_HISTORY_DATABASE_BUSY'
  | 'REGISTRY_HISTORY_DATABASE_MISMATCH'
  | 'REGISTRY_HISTORY_FENCE_CHANGED'
  | 'REGISTRY_HISTORY_INFRASTRUCTURE_FAILED';

export type HistoryAdoptionOperatorStage =
  | 'environment'
  | 'current-read'
  | 'current-metadata'
  | 'current-body'
  | 'descriptor'
  | 'descriptor-trust'
  | 'descriptor-signature'
  | 'index-read'
  | 'index-metadata'
  | 'index-body'
  | 'index-integrity'
  | 'index-empty'
  | 'opening-directory-read'
  | 'opening-directory-metadata'
  | 'opening-directory-integrity'
  | 'opening-directory-empty'
  | 'chronology'
  | 'source-envelope';

/** Stable operator boundary: provider bodies, credentials and SQL stay out. */
export class WorkshopRegistryHistoryAdoptionError extends Error {
  readonly operatorStage: HistoryAdoptionOperatorStage | undefined;

  constructor(
    readonly code: HistoryAdoptionErrorCode,
    options?: ErrorOptions & Readonly<{
      operatorStage?: HistoryAdoptionOperatorStage;
    }>,
  ) {
    super(code, options);
    this.name = 'WorkshopRegistryHistoryAdoptionError';
    this.operatorStage = options?.operatorStage;
  }
}

function exactObjectMatches(
  expected: HistoryAdoptionObject | null,
  actual: HistoryAdoptionObject | null,
): boolean {
  if (expected === null || actual === null) return expected === actual;
  return expected.pathname === actual.pathname
    && expected.sha256 === actual.sha256
    && expected.byteLength === actual.byteLength
    && expected.canonicalJson === actual.canonicalJson
    && expected.url === actual.url
    && expected.etag === actual.etag
    && expected.uploadedAt.getTime() === actual.uploadedAt.getTime();
}

function exactFenceMatches(
  expected: HistoryAdoptionCandidate,
  actual: HistoryAdoptionCandidate,
): boolean {
  return actual.environment === expected.environment
    && actual.trustDomain === expected.trustDomain
    && actual.currentEtag === expected.currentEtag
    && actual.currentUploadedAt.getTime() === expected.currentUploadedAt.getTime()
    && actual.descriptorCanonicalJson === expected.descriptorCanonicalJson
    && actual.descriptorHash === expected.descriptorHash
    && exactObjectMatches(expected.index, actual.index)
    && exactObjectMatches(expected.openingDirectory, actual.openingDirectory)
    && actual.idempotencyKey === expected.idempotencyKey
    && actual.sourceHash === expected.sourceHash;
}

type HistoryAdoptionService = Readonly<{
  prepare(): Promise<HistoryAdoptionResult>;
  apply(): Promise<HistoryAdoptionResult>;
}>;

/**
 * The apply fence is re-read only after the persistence adapter owns the
 * Registry writer lock and has proved the durable state adoptable.
 */
export function createHistoryAdoptionService(
  source: HistoryAdoptionSource,
  persistence: HistoryAdoptionPersistence,
): HistoryAdoptionService {
  async function readCandidate(): Promise<
    HistoryAdoptionCandidate
  > {
    try {
      return await source.readAuthenticatedEmptyCurrent();
    } catch (error) {
      if (error instanceof WorkshopRegistryHistoryAdoptionError) throw error;
      throw new WorkshopRegistryHistoryAdoptionError(
        'REGISTRY_HISTORY_SOURCE_INVALID',
        { cause: error },
      );
    }
  }

  return Object.freeze({
    async prepare() {
      const candidate = await readCandidate();
      await persistence.inspect(candidate);
      return Object.freeze({
        environment: candidate.environment,
        generation: candidate.descriptor.generation,
        changed: false,
      });
    },
    async apply() {
      const candidate = await readCandidate();
      const changed = await persistence.apply(candidate, async () => {
        const fenced = await readCandidate();
        if (!exactFenceMatches(candidate, fenced)) {
          throw new WorkshopRegistryHistoryAdoptionError(
            'REGISTRY_HISTORY_FENCE_CHANGED',
          );
        }
      });
      return Object.freeze({
        environment: candidate.environment,
        generation: candidate.descriptor.generation,
        changed,
      });
    },
  });
}
