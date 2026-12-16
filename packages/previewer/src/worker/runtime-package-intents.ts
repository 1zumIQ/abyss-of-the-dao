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

/** Only committed intents persist. Newer requests already carry their desired operation. */
export class WorkshopPreviewPackageIntentCoordinator {
  readonly #current = new Map<string, WorkshopPreviewPackageIntent>();

  get current(): ReadonlyMap<string, WorkshopPreviewPackageIntent> {
    return this.#current;
  }

  matches(packageId: string, intent: WorkshopPreviewPackageIntentInput): boolean {
    const current = this.#current.get(packageId);
    return intent.operation === 'clear'
      ? current === undefined
      : current?.operation === intent.operation
        && (intent.operation !== 'pin' || current.version === intent.version);
  }

  commit(packageId: string, intent: WorkshopPreviewPackageIntentInput): void {
    if (intent.operation === 'clear') this.#current.delete(packageId);
    else this.#current.set(packageId, intent.operation === 'pin'
      ? Object.freeze({ operation: intent.operation, version: intent.version })
      : Object.freeze({ operation: intent.operation, version: null }));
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
  }

  clear(): void {
    this.#current.clear();
  }
}
