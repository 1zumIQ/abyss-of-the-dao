import { samePackageIntent, type ActivePackageIntent, type PackageIntent } from '@daoyuan/previewer/domain/package-intent';

export type WorkshopPreviewPackageIntentUndo = Readonly<{
  packageId: string;
  previousIntent: ActivePackageIntent | undefined;
}>;

export type WorkshopPreviewPackageIntentCheckpoint = Readonly<{
  packageIntents: readonly (
    readonly [string, ActivePackageIntent]
  )[];
}>;

/** Only committed intents persist. Newer requests already carry their desired operation. */
export class WorkshopPreviewPackageIntentCoordinator {
  readonly #current = new Map<string, ActivePackageIntent>();

  get current(): ReadonlyMap<string, ActivePackageIntent> {
    return this.#current;
  }

  matches(packageId: string, intent: PackageIntent): boolean {
    return samePackageIntent(this.#current.get(packageId), intent);
  }

  commit(packageId: string, intent: PackageIntent): void {
    if (intent.operation === 'clear') this.#current.delete(packageId);
    else this.#current.set(packageId, Object.freeze(intent.operation === 'pin' ? intent : { ...intent, version: null }));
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
