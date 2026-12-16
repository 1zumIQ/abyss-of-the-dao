import type { WorkshopPreviewWorkerRequest } from './protocol';

export type WorkshopPreviewPackageIntent =
  | Readonly<{ operation: 'add-unlocked'; version: null }>
  | Readonly<{ operation: 'pin'; version: string }>
  | Readonly<{ operation: 'remove'; version: null }>;

type WorkshopPreviewPackageIntentInput = Extract<
  WorkshopPreviewWorkerRequest,
  { kind: 'set-package-intent' }
>['intent'];

export type WorkshopPreviewPackageIntentUndo = Readonly<{
  packageId: string;
  previousIntent: WorkshopPreviewPackageIntent | undefined;
}>;

export type WorkshopPreviewPackageIntentCheckpoint = Readonly<{
  packageIntents: readonly (
    readonly [string, WorkshopPreviewPackageIntent]
  )[];
}>;

export function copyWorkshopPreviewPackageIntent(
  intent: WorkshopPreviewPackageIntent | undefined,
): WorkshopPreviewPackageIntent | undefined {
  return intent ? Object.freeze({ ...intent }) : undefined;
}

function packageIntentsEqual(
  left: WorkshopPreviewPackageIntent | undefined,
  right: WorkshopPreviewPackageIntent | undefined,
): boolean {
  return left?.operation === right?.operation
    && left?.version === right?.version;
}

/**
 * Owns the committed resolver intent overlay and its newest desired successor.
 * The Worker facade coordinates actions; this private reducer keeps mutation,
 * rollback, and stale-intent coalescing in one place.
 */
export class WorkshopPreviewPackageIntentCoordinator {
  readonly #current = new Map<string, WorkshopPreviewPackageIntent>();
  readonly #desired = new Map<string, WorkshopPreviewPackageIntent>();

  get current(): ReadonlyMap<string, WorkshopPreviewPackageIntent> {
    return this.#current;
  }

  desiredMatchesCurrent(packageId: string): boolean {
    return packageIntentsEqual(
      this.#current.get(packageId),
      this.#desired.get(packageId),
    );
  }

  stage(packageId: string, intent: WorkshopPreviewPackageIntentInput): void {
    this.#set(this.#desired, packageId, intent);
  }

  #set(
    target: Map<string, WorkshopPreviewPackageIntent>,
    packageId: string,
    intent: WorkshopPreviewPackageIntentInput,
  ): void {
    if (intent.operation === 'clear') target.delete(packageId);
    else target.set(packageId, intent.operation === 'pin'
      ? Object.freeze({ operation: intent.operation, version: intent.version })
      : Object.freeze({ operation: intent.operation, version: null }));
  }

  commit(packageId: string, intent: WorkshopPreviewPackageIntentInput): void {
    this.commitBatch([{ packageId, intent }]);
  }

  commitBatch(intents: readonly Readonly<{
    packageId: string;
    intent: WorkshopPreviewPackageIntentInput;
  }>[]): void {
    for (const { packageId, intent } of intents) this.#set(this.#current, packageId, intent);
    this.synchronizeDesired();
  }

  captureUndo(packageId: string): WorkshopPreviewPackageIntentUndo {
    return Object.freeze({
      packageId,
      previousIntent: this.#current.get(packageId),
    });
  }

  restoreUndo(...records: readonly WorkshopPreviewPackageIntentUndo[]): void {
    for (const { packageId, previousIntent } of records) {
      if (previousIntent) this.#current.set(packageId, previousIntent);
      else this.#current.delete(packageId);
    }
    this.synchronizeDesired();
  }

  capture(): WorkshopPreviewPackageIntentCheckpoint {
    return Object.freeze({
      packageIntents: Object.freeze([...this.#current]),
    });
  }

  restore(checkpoint: WorkshopPreviewPackageIntentCheckpoint): void {
    this.#current.clear();
    checkpoint.packageIntents.forEach(([packageId, intent]) => {
      this.#current.set(packageId, intent);
    });
    this.synchronizeDesired();
  }

  synchronizeDesired(): void {
    this.#desired.clear();
    for (const [packageId, intent] of this.#current) {
      this.#desired.set(packageId, intent);
    }
  }

  clear(): void {
    this.#current.clear();
    this.#desired.clear();
  }
}
