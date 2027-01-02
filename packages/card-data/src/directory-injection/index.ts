import { declaresInjection } from '@daoyuan/content/workshop-identity';
import { compileDirectoryWithIssues, directoryControllerUids, directoryUids } from '@daoyuan/card-data/bundles';
import {
  directoryControllersFor, directoryControllerState, matchesDirectoryTitle, readsWorkshopDirectories, workshopDirectoryController,
  type DirectoryControllerState, type WorkshopDirectory,
} from '@daoyuan/domain/tavern/directory-contract';
import { indexWorldbookEntries } from '@daoyuan/domain/tavern/worldbook';

import type { directoryControllerReasons, DirectoryInjectionReason, DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';

type ControllerReason = typeof directoryControllerReasons[number];
type DirectoryReason = Exclude<DirectoryInjectionReason, ControllerReason>;

/** A recognized call can still use the filter when other reads are missing or repeated. */
export type DirectoryState<Output = { filter: NonNullable<ReturnType<typeof compileDirectoryWithIssues>['filter']> }> =
  | Readonly<{ status: 'filtered' } & Output>
  | Readonly<{ status: 'partial'; reason: 'controller-incomplete' } & Output>
  /** Its controller reads the runtime, which has only the original text to give. */
  | Readonly<{ status: 'unfiltered'; reason: Exclude<DirectoryReason, 'rows-invalid'> }>
  /** Controlled names that no row of the directory lists, or that several do. */
  | Readonly<{ status: 'unfiltered'; reason: 'rows-invalid'; missingRows: number; repeatedRows: number }>
  | Readonly<{ status: 'not-injected'; reason: ControllerReason }>;

export type DirectoryInjection = DirectoryInjectionStatus & Readonly<{
  directories: Readonly<Record<WorkshopDirectory, DirectoryState>>;
}>;

/** The character's own Workshop book as the ownership check found it. Another character's book is `missing`. */
export type CharacterWorkshopBook = 'linked' | 'unlinked' | 'ambiguous' | 'missing';

const bookReasons = {
  linked: null, unlinked: 'managed-worldbook-unbound', ambiguous: 'ownership-ambiguous', missing: 'managed-worldbook-missing',
} as const satisfies Record<CharacterWorkshopBook, ControllerReason | null>;

const stateReasons = {
  injected: null, edited: null, original: 'controller-original', incomplete: 'controller-incomplete', changed: 'controller-changed',
} as const satisfies Record<DirectoryControllerState['status'], ControllerReason | null>;

const directoryKinds = Object.keys(directoryUids) as WorkshopDirectory[];

type PrimaryBook = Parameters<typeof indexWorldbookEntries<Readonly<{ uid: number; name: string; content: string }>>>[0];

/**
 * Whether the installed injection filters each directory in chat now, why
 * not, and which recovery applies. Chat and Preview both decide with it. It
 * takes what the caller has read, so a failed read must never be passed as
 * an absent book. Null for a card whose Workshop book records no controller
 * and whose primary book holds no signed read: it reads its own directories.
 *
 * The answer allows reading only. The recorded card version does not matter
 * to it, because the reads do not depend on that version; writing keeps its own checks.
 */
export function assessDirectoryInjection({ coreVersion, workshopBook, replacements, primary }: Readonly<{
  /** Undefined for a card Workshop does not recognize. */
  coreVersion: string | undefined;
  workshopBook: CharacterWorkshopBook;
  /** What the character's Workshop book records; empty without one, and no evidence while it is ambiguous. */
  replacements: readonly Readonly<{
    target: Readonly<{ entryId: string }>;
    declarations: readonly Readonly<{ packageId: string }>[];
  }>[];
  primary: PrimaryBook | null;
}>): DirectoryInjection | null {
  const { controllers } = workshopDirectoryController;
  const recorded = controllers.filter(({ entryId }) => workshopBook !== 'ambiguous' && replacements.some(({ target, declarations }) => (
    target.entryId === entryId && declaresInjection(declarations)
  )));
  if (!recorded.length && !primary?.entries.some(({ content }) => readsWorkshopDirectories(content))) return null;

  const entries = indexWorldbookEntries(primary ?? { entries: [], unusableItems: [] });
  const states = controllers.map((controller) => {
    const entry = entries.get(directoryControllerUids[controller.entryId]);
    return entry ? directoryControllerState(entry.content, controller) : null;
  });
  const installation = coreVersion === undefined ? 'card-unrecognized'
    : !directoryControllersFor(coreVersion).length ? 'card-unsupported'
      : bookReasons[workshopBook]
        ?? (recorded.length < controllers.length ? 'injection-unrecorded' : !entries.size ? 'primary-worldbook-missing' : null);

  function assess(kind: WorkshopDirectory): DirectoryState {
    const state = states[controllers.findIndex(({ reads }) => reads.some(read => read.key === kind))];
    const detached = installation ?? (state ? stateReasons[state.status] : 'controller-missing');
    const partial = !installation && state?.status === 'incomplete' && state.seen.has(kind);
    if (detached && !partial) return { status: 'not-injected', reason: detached };
    const entry = entries.get(directoryUids[kind]);
    if (!entry) return { status: 'unfiltered', reason: entry === null ? 'entry-repeated' : 'entry-missing' };
    if (!matchesDirectoryTitle(kind, entry.name)) return { status: 'unfiltered', reason: 'entry-retitled' };
    const { filter, issues } = compileDirectoryWithIssues(kind, entry.content);
    if (filter) return partial ? { status: 'partial', reason: 'controller-incomplete', filter } : { status: 'filtered', filter };
    const missingRows = issues.filter(({ lines }) => lines.length === 0).length;
    return { status: 'unfiltered', reason: 'rows-invalid', missingRows, repeatedRows: issues.length - missingRows };
  }
  const directories = {
    factions: assess('factions'), characters: assess('characters'), immortalCharacters: assess('immortalCharacters'),
  };
  const failed = Object.values(directories).filter(state => state.status !== 'filtered');
  const reason = (failed.find(({ status }) => status === 'not-injected') ?? failed[0])?.reason ?? null;
  const affected = installation ? [] : directoryKinds.flatMap((kind) => {
    const state = directories[kind];
    return state.status !== 'filtered' && state.reason === reason
      ? [{ uid: directoryUids[kind], title: workshopDirectoryController.names[kind] }] : [];
  });
  const recovery = installation === 'managed-worldbook-unbound' ? 'relink'
    : installation === 'managed-worldbook-missing' || installation === 'injection-unrecorded'
      // Recording injection writes both controllers whole, so each must hold nothing but the card's text and its reads,
      // and a signed read elsewhere in the book is no installation.
      ? (recorded.length || states.some(state => state?.status === 'injected'))
        && states.every(state => state?.status === 'injected' || state?.status === 'original') ? 'record' : null
      : installation === null && states.some(state => state?.status === 'original') ? 'restore' : null;
  return { reason, affected, recovery, directories };
}
