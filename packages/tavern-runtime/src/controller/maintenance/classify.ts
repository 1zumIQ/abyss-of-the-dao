import {
  workshopTavernOwnerConcernsCurrentCard,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernInstallationOwnerV1,
  type WorkshopTavernInstallationReasonV1,
  type WorkshopTavernInstallationRecordActionV1,
  type WorkshopTavernInstallationStatusV1,
} from '@daoyuan/domain/tavern';

import type {
  WorkshopTavernCharacterBindings,
  WorkshopTavernInstallationScan,
  WorkshopTavernInstallationScanBook,
} from '../../adapters';
import type { WorkshopTavernCharacterLinks } from '../../shared/read-bridge';
import {
  isWorkshopWorldbookName,
  workshopTavernCharacterLinkKey,
  type WorkshopTavernInstallationLedger,
} from '../../domain';
import { inspectManagedWorldbook } from '../inventory';
import { evaluateWorkshopWorldbookControls, workshopWorldbookOwnershipReasons } from '../ownership';

/** What one durable maintenance read observed, before classification. */
export type MaintenanceObservation = Readonly<{
  scan: WorkshopTavernInstallationScan;
  readControls: ReturnType<typeof installationControlReader>;
  links: WorkshopTavernCharacterLinks;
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
  /** Every card's links are known and no other card links it, so deleting it cannot reach another card. */
  exclusiveToCurrentCard: boolean;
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
    healthy: boolean;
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
}>, readControls?: MaintenanceObservation['readControls']): Readonly<{
  managedWorldbookName: string | null;
  ownershipBlocked: boolean;
  healthy: boolean;
}> {
  const existing = new Set(input.workshopWorldbookNames);
  const unreadable = new Set(input.books.flatMap((book) => book.status === 'unreadable' ? [book.name] : []));
  // A capture fails on these links before it decides ownership.
  const linkBlocked = input.bindings.additional.some((name) => (
    isWorkshopWorldbookName(name) && (!existing.has(name) || unreadable.has(name))
  ));
  const ownership = inspectManagedWorldbook({
    characterId: input.characterId,
    cardName: '',
    bindings: input.bindings,
    worldbookNames: input.workshopWorldbookNames,
    ownershipWorldbooks: input.books.flatMap((book) => (
      book.status === 'read' ? [book] : []
    )),
  }, readControls);
  const ownershipBlocked = linkBlocked || ownership.ownershipBlocked;
  return {
    managedWorldbookName: ownership.managed?.name ?? null,
    ownershipBlocked,
    healthy: !ownershipBlocked
      && !ownership.diagnostics.some(({ code }) => code === 'orphan-binding-marker'),
  };
}

/** A simulated detach gets new controls. A fresh durable scan gets a new reader. */
export function installationControlReader(characterId: string) {
  type Book = Parameters<typeof evaluateWorkshopWorldbookControls>[0];
  const decoded = new Map<Book['controls'], ReturnType<typeof evaluateWorkshopWorldbookControls>>();
  return (book: Book) => {
    const cached = decoded.get(book.controls);
    if (cached?.name === book.name) return cached;
    const controls = evaluateWorkshopWorldbookControls(book, characterId);
    decoded.set(book.controls, controls);
    return controls;
  };
}

export function otherClaimantIds(
  scan: WorkshopTavernInstallationScan,
  readControls: MaintenanceObservation['readControls'],
): readonly string[] {
  const ids = new Set<string>();
  for (const book of scan.books) {
    if (book.status !== 'read') continue;
    for (const { data } of readControls(book).bindings) {
      if (data.characterId !== scan.characterId) ids.add(data.characterId);
    }
  }
  return [...ids];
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
  for (const card of links.cards) {
    if (card.characterKey === currentKey) continue;
    for (const name of card.worldbookNames) {
      const linkers = otherLinkers.get(name);
      if (linkers) linkers.push(card.characterKey);
      else otherLinkers.set(name, [card.characterKey]);
    }
  }
  return {
    observation,
    scan,
    currentLinks: new Set(scan.bindings.additional.filter(isWorkshopWorldbookName)),
    cardsByKey: new Map(links.cards.map((card) => [card.characterKey, card])),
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
  const { scan, currentLinks, cardsByKey, otherLinkers } = context;
  const { links } = context.observation;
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
  const controls = context.observation.readControls(book);
  const ledger = controls.ledgers.length === 1 && controls.ledgerCount === 1 ? controls.ledgers[0].data : null;
  const claimantId = controls.bindings.length === 1 && controls.bindingCount === 1
    ? controls.bindings[0].data.characterId
    : null;
  const claimsCurrent = claimantId === scan.characterId;
  const claimantKey = claimantId === null ? null : workshopTavernCharacterLinkKey(claimantId);
  const claimantCard = claimantKey === null ? undefined : cardsByKey.get(claimantKey);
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
  const relation: WorkshopTavernInstallationOwnerV1['relation'] = controls.claimsCharacter
    ? 'current'
    : claimantId === null ? 'none'
      : claimantCard?.characterId != null ? 'other' : links.complete ? 'missing' : 'unknown';
  const owner = ownerOf(
    context,
    book.name,
    relation,
    relation === 'current' ? scan.cardName : claimantCard?.displayName ?? null,
  );
  if (structural.length > 0 || claimantId === null || claimantKey === null) {
    // A damaged book that still claims the current card blocks its ownership
    // until that claim is removed, so it belongs to the current card's problems.
    return {
      ...base,
      status: 'invalid',
      reasons: structural,
      owner,
      claimantId: null,
      claimsCurrent: controls.claimsCharacter,
      ledger,
    };
  }
  const draft = { ...base, owner, claimantId, claimsCurrent, ledger };
  if ((currentLinks.has(book.name) && !claimsCurrent) || otherLinkers.get(book.name)?.some((key) => key !== claimantKey)) {
    return { ...draft, status: 'ambiguous', reasons: ['character-mismatch'] };
  }
  if (linkedByClaimant || (!claimsCurrent && !links.complete)) {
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

function isExclusive(context: ClassifyContext, draft: Draft): boolean {
  return context.observation.links.complete && draft.linkedByOtherCards === 0;
}

/**
 * The repairs offered on one record. Each mirrors what the current card's
 * ownership postcondition needs: a claim of the current card is bound or
 * detached (a damaged one only detached), any other unusable link is unbound.
 */
function recordActions(
  context: ClassifyContext,
  draft: Draft,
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
    && isExclusive(context, draft)
    && !draft.primaryLink
  ) {
    actions.push('delete');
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
  const { scan, links } = observation;
  const drafts = [...scan.books.map((book) => classifyBook(context, book)), ...danglingDrafts(context)];

  // A card can own one installation: several valid claimants are all ambiguous.
  const claimants = drafts.filter((draft) => draft.claimantId === scan.characterId);
  if (claimants.length > 1) {
    for (const draft of claimants) {
      draft.status = 'ambiguous';
      draft.reasons = [...draft.reasons, 'multiple-candidates'];
    }
  }
  const records = drafts.map((draft): ClassifiedInstallationRecord => {
    if (draft.primaryLink) draft.reasons = [...draft.reasons, 'primary-link'];
    const actions = recordActions(context, draft);
    const { linkedByOtherCards: _others, primaryLink: _primary, claimsCurrent: _claims, ...record } = draft;
    const diagnostic = record.diagnostic ?? links.diagnostic;
    return {
      ...record,
      exclusiveToCurrentCard: isExclusive(context, draft),
      ...(diagnostic === undefined ? {} : { diagnostic }),
      actions,
    };
  });
  const relevant = (record: ClassifiedInstallationRecord) => (
    workshopTavernOwnerConcernsCurrentCard(record.owner)
  );
  const ownership = inspectCurrentCardOwnership(scan, observation.readControls);
  return {
    observation,
    coverage: {
      // An unreadable book's ownership is unknown, so it leaves the check incomplete too.
      worldbooksComplete: scan.omittedBookCount === 0 && scan.books.every(({ status }) => status === 'read'),
      omittedWorldbookCount: scan.omittedBookCount,
      characterLinks: links.complete ? 'all-cards' : 'current-card',
    },
    currentCard: {
      displayName: scan.cardName,
      ...ownership,
    },
    records: [...records.filter(relevant), ...records.filter((record) => !relevant(record))],
  };
}
