/** Why the signed controllers cannot take a directory from the Tavern runtime. */
export const directoryControllerReasons = [
  'card-unrecognized', 'card-unsupported',
  'ownership-ambiguous', 'managed-worldbook-missing', 'managed-worldbook-unbound', 'injection-unrecorded',
  'primary-worldbook-missing',
  'controller-missing', 'controller-original', 'controller-incomplete', 'controller-changed',
] as const;

/** Every reason, with why the runtime cannot filter a directory that a working controller reads. */
export const directoryInjectionReasons = [
  ...directoryControllerReasons, 'entry-missing', 'entry-repeated', 'entry-retitled', 'rows-invalid',
] as const;
export type DirectoryInjectionReason = typeof directoryInjectionReasons[number];

/**
 * What makes the directories filter again: link the character's own Workshop
 * book, record the injection its primary book already holds, or restore the
 * controllers a reimport returned to the card's originals.
 */
export const directoryInjectionRecoveries = ['relink', 'record', 'restore'] as const;

/** What a surface shows of an assessment. Nothing is set while every directory is filtered. */
export type DirectoryInjectionStatus = Readonly<{
  /** The first thing that keeps a directory from being filtered. */
  reason: DirectoryInjectionReason | null;
  /** The directories whose entry or controller has this reason, by the card's UID and title. Empty when it is about the whole card. */
  affected: readonly Readonly<{ uid: number; title: string }>[];
  /** Null when nothing is needed, or when a recovery could overwrite content that is not Workshop's. */
  recovery: typeof directoryInjectionRecoveries[number] | null;
}>;
