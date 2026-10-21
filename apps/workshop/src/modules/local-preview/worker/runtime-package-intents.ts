import type { WorkshopPreviewWorkerRequest } from './protocol';

export type WorkshopPreviewPackageIntent =
  | Readonly<{ operation: 'add-unlocked'; version: null }>
  | Readonly<{ operation: 'pin'; version: string }>
  | Readonly<{ operation: 'remove'; version: null }>;

export type WorkshopPreviewPackageIntentInput = Extract<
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
    if (intent.operation === 'clear') {
      this.#desired.delete(packageId);
      return;
    }
    const desired: WorkshopPreviewPackageIntent = intent.operation === 'pin'
      ? Object.freeze({ operation: 'pin', version: intent.version })
      : intent.operation === 'remove'
        ? Object.freeze({ operation: 'remove', version: null })
        : Object.freeze({ operation: 'add-unlocked', version: null });
    this.#desired.set(packageId, desired);
  }

  commit(packageId: string, intent: WorkshopPreviewPackageIntentInput): void {
    if (intent.operation === 'clear') {
      this.#current.delete(packageId);
    } else if (intent.operation === 'remove') {
      this.#current.set(packageId, Object.freeze({
        operation: 'remove',
        version: null,
      }));
    } else if (intent.operation === 'pin') {
      this.#current.set(packageId, Object.freeze({
        operation: 'pin',
        version: intent.version,
      }));
    } else {
      this.#current.set(packageId, Object.freeze({
        operation: 'add-unlocked',
        version: null,
      }));
    }
    this.synchronizeDesired();
  }

  captureUndo(packageId: string): WorkshopPreviewPackageIntentUndo {
    return Object.freeze({
      packageId,
      previousIntent: copyWorkshopPreviewPackageIntent(
        this.#current.get(packageId),
      ),
    });
  }

  restoreUndo(undo: WorkshopPreviewPackageIntentUndo): void {
    if (undo.previousIntent) {
      this.#current.set(undo.packageId, undo.previousIntent);
    } else {
      this.#current.delete(undo.packageId);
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
      this.#desired.set(
        packageId,
        copyWorkshopPreviewPackageIntent(intent)!,
      );
    }
  }

  clear(): void {
    this.#current.clear();
    this.#desired.clear();
  }
}
