import type {
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernInstallationOwnerV1,
  WorkshopTavernInstallationReasonV1,
  WorkshopTavernInstallationRecordActionV1,
  WorkshopTavernInstallationStatusV1,
} from '@daoyuan/domain/tavern';

import type {
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterLinks,
  WorkshopTavernInstallationScan,
  WorkshopTavernInstallationScanBook,
} from '../../adapters';
import {
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  workshopTavernCharacterLinkKey,
  type WorkshopTavernInstallationLedger,
} from '../../domain';
import { inspectManagedWorldbook } from '../inventory';
import { evaluateWorkshopWorldbookControls, workshopWorldbookOwnershipReasons } from '../ownership';

/** What one durable maintenance read observed, before classification. */
export type MaintenanceObservation = Readonly<{
  scan: WorkshopTavernInstallationScan;
  /** Null when this host cannot describe other cards' links, or the read failed. */
  links: WorkshopTavernCharacterLinks | null;
  canDetachBindings: boolean;
  canDeleteWorldbooks: boolean;
}>;

/**
 * One inspected record with the host facts the wire never carries. `book`
 * records exist; a `link` record is a saved card link to a missing book.
 */
export type ClassifiedInstallationRecord = Readonly<{
  kind: 'book' | 'link';
  worldbookName: string;
  status: WorkshopTavernInstallationStatusV1;
  reasons: readonly WorkshopTavernInstallationReasonV1[];
  owner: WorkshopTavernInstallationOwnerV1;
  /** The valid Binding's character, when the book has one valid control pair. */
  claimantId: string | null;
  ledger: WorkshopTavernInstallationLedger | null;
  diagnostic?: WorkshopTavernFailureDiagnostic;
  actions: readonly WorkshopTavernInstallationRecordActionV1[];
}>;

export type InstallationMaintenanceView = Readonly<{
  observation: MaintenanceObservation;
  coverage: Readonly<{
    worldbooksComplete: boolean;
    omittedWorldbookCount: number;
    characterLinks: 'all-cards' | 'current-card';
  }>;
  currentCard: Readonly<{
    displayName: string;
    managedWorldbookName: string | null;
    ownershipBlocked: boolean;
  }>;
  /** Records the current card links or claims come first. */
  records: readonly ClassifiedInstallationRecord[];
}>;

/**
 * The current card's Workshop ownership as a capture sees it, and whether it
 * meets the maintenance postcondition: one installation at most, no unbound
 * claimant, and no Workshop link that is missing or unreadable.
 */
export function inspectCurrentCardOwnership(input: Readonly<{
  characterId: string;
  bindings: WorkshopTavernCharacterBindings;
  workshopWorldbookNames: readonly string[];
  books: readonly WorkshopTavernInstallationScanBook[];
}>): Readonly<{
  managedWorldbookName: string | null;
  ownershipBlocked: boolean;
  healthy: boolean;
}> {
  const existing = new Set(input.workshopWorldbookNames);
  const unreadable = new Set(input.books.flatMap((book) => book.status === 'unreadable' ? [book.name] : []));
  // A capture fails on these links before it decides ownership.
  const linkBlocked = input.bindings.additional.some((name) => (
    name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX) && (!existing.has(name) || unreadable.has(name))
  ));
  const ownership = inspectManagedWorldbook({
    characterId: input.characterId,
    cardName: '',
    bindings: input.bindings,
    worldbookNames: input.workshopWorldbookNames,
    ownershipWorldbooks: input.books.flatMap((book) => (
      book.status === 'read' ? [{ name: book.name, controls: book.controls }] : []
    )),
  });
  const ownershipBlocked = linkBlocked || ownership.ownershipBlocked;
  return {
    managedWorldbookName: ownership.managed?.name ?? null,
    ownershipBlocked,
    healthy: !ownershipBlocked
      && !ownership.diagnostics.some(({ code }) => code === 'orphan-binding-marker'),
  };
}

/**
 * Every character other than the current one that a valid Binding claims.
 * Their links decide whether such a book is bound, orphaned or ambiguous.
 */
export function otherClaimantIds(scan: WorkshopTavernInstallationScan): readonly string[] {
  return [...new Set(scan.books.flatMap((book) => (
    book.status === 'read'
      ? evaluateWorkshopWorldbookControls(book, scan.characterId).bindings.flatMap(({ data }) => (
          data.characterId === scan.characterId ? [] : [data.characterId]
        ))
      : []
  )))];
}

type Draft = {
  kind: 'book' | 'link';
  worldbookName: string;
  status: WorkshopTavernInstallationStatusV1;
  reasons: WorkshopTavernInstallationReasonV1[];
  owner: WorkshopTavernInstallationOwnerV1;
  claimantId: string | null;
  /** A Binding on this book claims the current card, valid pair or not. */
  claimsCurrent: boolean;
  ledger: WorkshopTavernInstallationLedger | null;
  diagnostic?: WorkshopTavernFailureDiagnostic;
  linkedByOtherCards: number;
  primaryLink: boolean;
};

/** The facts every record of one classification is decided against. */
type ClassifyContext = Readonly<{
  observation: MaintenanceObservation;
  scan: WorkshopTavernInstallationScan;
  /** Every card's links, or null when some may be unlisted. */
  completeLinks: WorkshopTavernCharacterLinks | null;
  /** The current card's Workshop links. */
  currentLinks: ReadonlySet<string>;
  cardsByKey: ReadonlyMap<string, WorkshopTavernCharacterLinks['cards'][number]>;
  /** Each Workshop name's other linking cards, by character key. */
  otherLinkers: ReadonlyMap<string, readonly string[]>;
}>;

function classifyContext(observation: MaintenanceObservation): ClassifyContext {
  const { scan, links } = observation;
  const currentKey = workshopTavernCharacterLinkKey(scan.characterId);
  const otherLinkers = new Map<string, string[]>();
  for (const card of links?.cards ?? []) {
    if (card.characterKey === currentKey) continue;
    for (const name of card.worldbookNames) {
      otherLinkers.set(name, [...otherLinkers.get(name) ?? [], card.characterKey]);
    }
  }
  return {
    observation,
    scan,
    completeLinks: links?.complete === true ? links : null,
    currentLinks: new Set(scan.bindings.additional.filter((name) => name.startsWith(WORKSHOP_TAVERN_WORLD_BOOK_PREFIX))),
    cardsByKey: new Map((links?.cards ?? []).map((card) => [card.characterKey, card])),
    otherLinkers,
  };
}

function ownerOf(
  context: ClassifyContext,
  name: string,
  relation: WorkshopTavernInstallationOwnerV1['relation'],
  displayName: string | null,
): WorkshopTavernInstallationOwnerV1 {
  const linkedByCurrentCard = context.currentLinks.has(name);
  return {
    relation,
    displayName,
    linkedByCurrentCard,
    linkingCardCount: (linkedByCurrentCard ? 1 : 0) + (context.otherLinkers.get(name)?.length ?? 0),
  };
}

function classifyBook(context: ClassifyContext, book: WorkshopTavernInstallationScanBook): Draft {
  const { scan, completeLinks, currentLinks, cardsByKey, otherLinkers } = context;
  const base = {
    kind: 'book' as const,
    worldbookName: book.name,
    primaryLink: scan.bindings.primary === book.name,
    linkedByOtherCards: otherLinkers.get(book.name)?.length ?? 0,
  };
  if (book.status === 'unreadable') {
    return {
      ...base,
      status: 'unreadable',
      reasons: ['worldbook-unreadable'],
      owner: ownerOf(context, book.name, 'unknown', null),
      claimantId: null,
      claimsCurrent: false,
      ledger: null,
      diagnostic: book.diagnostic,
    };
  }
  const controls = evaluateWorkshopWorldbookControls(book, scan.characterId);
  const ledger = controls.ledgers.length === 1 && controls.ledgerCount === 1 ? controls.ledgers[0].data : null;
  const claimantId = controls.bindings.length === 1 && controls.bindingCount === 1
    ? controls.bindings[0].data.characterId
    : null;
  const claimsCurrent = claimantId === scan.characterId;
  const claimantKey = claimantId === null ? null : workshopTavernCharacterLinkKey(claimantId);
  const linkedByClaimant = claimantKey === null
    ? false
    : claimsCurrent
      ? currentLinks.has(book.name)
      : otherLinkers.get(book.name)?.includes(claimantKey) ?? false;
  const structural = workshopWorldbookOwnershipReasons(controls, linkedByClaimant)
    .filter((reason) => reason !== 'character-mismatch');
  if (controls.bindingCount === 0 && ledger !== null) {
    return {
      ...base,
      status: 'detached',
      reasons: structural.filter((reason) => reason === 'name-mismatch'),
      owner: ownerOf(context, book.name, 'none', null),
      claimantId: null,
      claimsCurrent: false,
      ledger,
    };
  }
  if (structural.length > 0 || claimantId === null || claimantKey === null) {
    // A damaged book that still claims the current card blocks its ownership
    // until that claim is removed, so it belongs to the current card's problems.
    const claimsCurrentCard = controls.claimsCharacter;
    return {
      ...base,
      status: 'invalid',
      reasons: structural,
      owner: ownerOf(context, book.name, claimsCurrentCard ? 'current' : 'none', claimsCurrentCard ? scan.cardName : null),
      claimantId: null,
      claimsCurrent: claimsCurrentCard,
      ledger,
    };
  }
  const claimantCard = cardsByKey.get(claimantKey);
  const relation: WorkshopTavernInstallationOwnerV1['relation'] = claimsCurrent
    ? 'current'
    : claimantCard?.characterId != null ? 'other' : completeLinks === null ? 'unknown' : 'missing';
  const owner = ownerOf(
    context,
    book.name,
    relation,
    claimsCurrent ? scan.cardName : claimantCard?.displayName ?? null,
  );
  const draft = { ...base, owner, claimantId, claimsCurrent, ledger };
  const otherNonClaimants = (otherLinkers.get(book.name) ?? []).filter((key) => key !== claimantKey);
  if ((currentLinks.has(book.name) && !claimsCurrent) || otherNonClaimants.length > 0) {
    return { ...draft, status: 'ambiguous', reasons: ['character-mismatch'] };
  }
  if (linkedByClaimant || (!claimsCurrent && completeLinks === null)) {
    // Without every card's links, another card's claim cannot be called an orphan.
    return { ...draft, status: 'bound', reasons: [] };
  }
  return {
    ...draft,
    status: 'orphan',
    reasons: relation === 'missing' ? ['unbound', 'claimant-missing'] : ['unbound'],
  };
}

/** One `link` record for each Workshop name a card links that no longer exists. */
function danglingDrafts(context: ClassifyContext): Draft[] {
  const { scan, currentLinks, cardsByKey, otherLinkers } = context;
  const existing = new Set(scan.workshopWorldbookNames);
  return [...new Set([...currentLinks, ...otherLinkers.keys()])]
    .filter((name) => !existing.has(name))
    .map((name) => {
      const linkedByCurrent = currentLinks.has(name);
      const firstOther = otherLinkers.get(name)?.[0];
      return {
        kind: 'link',
        worldbookName: name,
        status: 'dangling',
        reasons: ['worldbook-missing'],
        owner: ownerOf(
          context,
          name,
          linkedByCurrent ? 'current' : 'other',
          linkedByCurrent
            ? scan.cardName
            : firstOther === undefined ? null : cardsByKey.get(firstOther)?.displayName ?? null,
        ),
        claimantId: null,
        claimsCurrent: false,
        ledger: null,
        linkedByOtherCards: otherLinkers.get(name)?.length ?? 0,
        primaryLink: scan.bindings.primary === name,
      };
    });
}

/**
 * The repairs offered on one record. Each mirrors what the current card's
 * ownership postcondition needs: a claim of the current card is bound or
 * detached (a damaged one only detached), any other unusable link is unbound.
 */
function recordActions(
  context: ClassifyContext,
  draft: Draft,
  currentHasInstallation: boolean,
): WorkshopTavernInstallationRecordActionV1[] {
  const actions: WorkshopTavernInstallationRecordActionV1[] = [];
  const linkedByCurrent = draft.owner.linkedByCurrentCard;
  if (!draft.primaryLink && draft.status !== 'bound') {
    if (draft.claimsCurrent) {
      if (draft.status !== 'invalid' && !linkedByCurrent) actions.push('bind');
      // Detaching also unlinks the book from the current card.
      if (context.observation.canDetachBindings) actions.push('detach');
    } else if (linkedByCurrent) {
      actions.push('unbind');
    }
  }
  if (
    draft.kind === 'book'
    && draft.status !== 'unreadable'
    && context.observation.canDeleteWorldbooks
    && context.completeLinks !== null
    && draft.linkedByOtherCards === 0
    && !draft.primaryLink
  ) {
    actions.push('delete');
  }
  if (
    draft.ledger !== null
    && !draft.claimsCurrent
    && !currentHasInstallation
    && draft.ledger.packages.some(({ installationOwnership }) => installationOwnership === 'manual')
  ) {
    actions.push('migration-source');
  }
  return actions;
}

/**
 * Classifies every Workshop book and dangling Workshop link. Only the
 * current card's problems get repair actions; other cards' are report-only.
 * A record is deletable only when every card's links are known and no card
 * but the current one links it, since the same repair unlinks the current card.
 */
export function classifyInstallations(observation: MaintenanceObservation): InstallationMaintenanceView {
  const context = classifyContext(observation);
  const { scan, completeLinks } = context;
  const drafts = [...scan.books.map((book) => classifyBook(context, book)), ...danglingDrafts(context)];

  // A card can own one installation: several valid claimants are all ambiguous.
  const claimants = drafts.filter((draft) => draft.claimantId === scan.characterId);
  if (claimants.length > 1) {
    for (const draft of claimants) {
      draft.status = 'ambiguous';
      draft.reasons = [...draft.reasons, 'multiple-candidates'];
    }
  }
  const currentHasInstallation = context.currentLinks.size > 0 || claimants.length > 0;
  const records = drafts.map((draft): ClassifiedInstallationRecord => {
    if (draft.primaryLink) draft.reasons = [...draft.reasons, 'primary-link'];
    const actions = recordActions(context, draft, currentHasInstallation);
    const { linkedByOtherCards: _others, primaryLink: _primary, claimsCurrent: _claims, ...record } = draft;
    return Object.freeze({ ...record, reasons: Object.freeze(draft.reasons), actions: Object.freeze(actions) });
  });
  const relevant = (record: ClassifiedInstallationRecord) => (
    record.owner.linkedByCurrentCard || record.owner.relation === 'current'
  );
  const ownership = inspectCurrentCardOwnership(scan);
  return Object.freeze({
    observation,
    coverage: Object.freeze({
      worldbooksComplete: scan.omittedBookCount === 0,
      omittedWorldbookCount: scan.omittedBookCount,
      characterLinks: completeLinks === null ? 'current-card' : 'all-cards',
    }),
    currentCard: Object.freeze({
      displayName: scan.cardName,
      managedWorldbookName: ownership.managedWorldbookName,
      ownershipBlocked: ownership.ownershipBlocked,
    }),
    records: Object.freeze([...records.filter(relevant), ...records.filter((record) => !relevant(record))]),
  });
}
