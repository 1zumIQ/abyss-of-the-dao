import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernHostMessageCodec,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import { inspectTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { expect } from 'vitest';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernAdapterEffect,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterLinks,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterRegexMutation,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernCharacterScriptMutation,
  WorkshopTavernInstallationScan,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookEnabledChange,
  WorkshopTavernWorldbookProjection,
} from '../../../adapters';
import { WorkshopTavernMutationConflictError } from '../../../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  workshopTavernWorldbookName,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../../../domain';
import { fromAsync } from '../../../shared/__fixtures__/from-async';
import { WorkshopTavernController } from '../../controller';
import type { WorkshopTavernCoreCardSource } from '../../replacements';

export const channelId = 'channel_0123456789';
export const sessionNonce = 'session_0123456789';
export const ids = {
  a: '123e4567-e89b-42d3-a456-426614174001',
  b: '123e4567-e89b-42d3-a456-426614174002',
  c: '123e4567-e89b-42d3-a456-426614174003',
  d: '123e4567-e89b-42d3-a456-426614174004',
  e: '123e4567-e89b-42d3-a456-426614174005',
} as const;
export const names = Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, workshopTavernWorldbookName(id)])) as
  Record<keyof typeof ids, string>;

export function binding(installationId: string, characterId: string): WorkshopTavernHostWorldbookEntry {
  return createWorkshopTavernControlEntry('binding', 0, {
    kind: 'character-binding',
    installationId,
    characterId,
  });
}

/** What a Ledger records besides its one package: installed extensions and in-place replacements. */
export type LedgerRecords = Readonly<{
  regexIds?: readonly string[];
  scriptIds?: readonly string[];
  replacements?: WorkshopTavernInstallationLedger['replacements'];
}>;

export function ledger(installationId: string, records: LedgerRecords = {}): WorkshopTavernHostWorldbookEntry {
  return createWorkshopTavernControlEntry('ledger', 1, {
    kind: 'installation-ledger',
    installationId,
    revision: 1,
    registry: { trustDomain: 'preview', generation: '1', indexSha256: 'c'.repeat(64) },
    planHash: 'd'.repeat(64),
    packages: [{
      packageId: 'mod:publisher.example',
      displayName: 'Example',
      installationOwnership: 'manual',
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      releaseDocumentSha256: 'b'.repeat(64),
      entries: [
        ...(records.regexIds ?? []).map((regexId, index) => ({ entryId: `regex-${index}`, kind: 'regex' as const, regexId })),
        ...(records.scriptIds ?? []).map((scriptId, index) => ({ entryId: `script-${index}`, kind: 'script' as const, scriptId })),
      ],
    }],
    replacements: [...records.replacements ?? []],
  });
}

export function userEntry(uid: number, content: string): WorkshopTavernHostWorldbookEntry {
  return { ...ledger(ids.a), uid, name: `User entry ${uid}`, content, extra: undefined } as never;
}

/** The fixture's raw book: entries keyed by uid, named in `comment` as SillyTavern stores them. */
function rawFingerprint(entries: readonly WorkshopTavernHostWorldbookEntry[]): string {
  return canonicalizeJson({
    entries: Object.fromEntries(entries.map((entry) => [String(entry.uid), { comment: entry.name, content: entry.content }])),
  });
}

/** A non-Workshop book's raw content: every stored field, since a core restore rewrites entries in place. */
function primaryFingerprint(entries: readonly WorkshopTavernHostWorldbookEntry[]): string {
  return JSON.stringify(entries);
}

const sameJson = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/**
 * A Tavern host holding Workshop books, the current card's links, other
 * cards' saved links, non-Workshop books the card may name as primary, the
 * card's Regexes and its Tavern Helper scripts. Every write checks the
 * values it expects and fails as a conflict when they changed. It offers no
 * chat or variable API.
 */
export class MaintenanceAdapter implements WorkshopTavernAdapter {
  characterId = 'alice.png';
  cardName = 'Alice';
  bindings: WorkshopTavernCharacterBindings = { primary: null, additional: [] };
  books = new Map<string, WorkshopTavernHostWorldbookEntry[]>();
  /** Non-Workshop books, such as the card's primary Worldbook; the installation scan never lists them. */
  primaryBooks = new Map<string, WorkshopTavernHostWorldbookEntry[]>();
  unreadable = new Set<string>();
  /** Other cards: avatar → display name and saved Workshop links. */
  cards = new Map<string, Readonly<{ name: string; links: string[] }>>([['bob.png', { name: 'Bob', links: [] }]]);
  /** The card's stored Regexes. */
  regexes: WorkshopTavernObservedRegexV1[] = [];
  /** The card's raw Tavern Helper script collection; null models a host without Tavern Helper. */
  scripts: unknown[] | null = [];
  installationMaintenance = { characterLinks: true, detachWorldbookBinding: true, deleteWorldbook: true };
  rewritesWorldbookEntries = true;
  readonly calls: string[] = [];
  checkWorldbookCache?: WorkshopTavernAdapter['checkWorldbookCache'];
  onWrite: ((call: string) => Promise<void> | void) | null = null;
  failRebind = false;
  ignoreRebind = false;
  detachDropsLedger = false;
  /** Acknowledges content rewrites of entries, Regexes and scripts but keeps the stored bodies. */
  keepsContentOnRewrite = false;

  /** Reads a capture through instead of this fixture, such as a real owner. */
  readScope: WorkshopTavernAdapter['createReadScope'] | null = null;

  createReadScope(options?: Parameters<WorkshopTavernAdapter['createReadScope']>[0]) {
    return this.readScope?.(options) ?? this;
  }

  close() {}

  getCurrentCharacterId() {
    return fromAsync(async () => {
      return this.characterId;
    });
  }

  scanOwnership(): WorkshopTavernAdapterEffect<WorkshopTavernOwnershipScan> {
    return fromAsync(async () => {
      return {
        characterId: this.characterId,
        cardName: this.cardName,
        bindings: structuredClone(this.bindings),
        worldbookNames: [...this.books.keys()],
        ownershipWorldbooks: [],
      };
    });
  }

  scanInstallations(): WorkshopTavernAdapterEffect<WorkshopTavernInstallationScan> {
    return fromAsync(async () => {
      return {
        characterId: this.characterId,
        cardName: this.cardName,
        bindings: structuredClone(this.bindings),
        workshopWorldbookNames: [...this.books.keys()],
        books: [...this.books].map(([name, entries]) => (this.unreadable.has(name)
          ? {
              name,
              status: 'unreadable' as const,
              diagnostic: {
                stage: 'ownership-scan' as const,
                field: 'worldbook-control-entry' as const,
                reason: 'host-operation-timeout' as const,
              },
            }
          : {
              name,
              status: 'read' as const,
              controls: entries.flatMap((entry) => {
                const kind = entry.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
                  ? 'binding' as const
                  : entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? 'ledger' as const : null;
                return kind === null ? [] : [{ kind, status: 'valid' as const, entry: structuredClone(entry) }];
              }),
            })),
        omittedBookCount: 0,
      };
    });
  }

  describeCharacterLinks(characterIds: readonly string[]): WorkshopTavernAdapterEffect<WorkshopTavernCharacterLinks> {
    return fromAsync(async () => {
      const key = (avatar: string) => avatar.replace(/\.[^/.]+$/u, '');
      const linked = [...this.cards].filter(([, card]) => card.links.length > 0);
      return {
        cards: [
          ...linked.map(([avatar, card]) => ({
            characterKey: key(avatar), characterId: avatar, displayName: card.name, worldbookNames: [...card.links],
          })),
          ...characterIds.filter((id) => !linked.some(([avatar]) => avatar === id)).map((id) => ({
            characterKey: key(id),
            characterId: this.cards.has(id) ? id : null,
            displayName: this.cards.get(id)?.name ?? null,
            worldbookNames: [],
          })),
        ],
        complete: true,
      };
    });
  }

  readWorldbook(
    name: string,
    options?: Parameters<WorkshopTavernAdapter['readWorldbook']>[1],
  ): WorkshopTavernAdapterEffect<WorkshopTavernWorldbookProjection> {
    return fromAsync(async () => {
      const primary = this.primaryBooks.get(name);
      if (primary !== undefined) {
        // Only a book Workshop does not manage may skip unusable entries.
        if (options?.skipUnusableEntries !== true) throw new Error('Maintenance read a primary Worldbook without skipping');
        return { name, entries: structuredClone(primary), rawFingerprint: primaryFingerprint(primary), unusableItems: [] };
      }
      // Repairs never depend on the content projection.
      if (options?.fingerprintOnly !== true) throw new Error('Maintenance read a projected Worldbook');
      const entries = this.books.get(name);
      if (entries === undefined) throw new Error('Fixture Worldbook is unavailable');
      return { name, entries: structuredClone(entries), rawFingerprint: rawFingerprint(entries), unusableItems: [] };
    });
  }

  /** Removes only the Binding entries, as the owner does on the raw book. */
  detachWorldbookBinding(name: string, expected: WorkshopTavernWorldbookProjection) {
    return fromAsync(async () => {
      this.calls.push(`detach:${name}`);
      await this.onWrite?.(`detach:${name}`);
      const entries = this.books.get(name);
      if (entries === undefined || rawFingerprint(entries) !== expected.rawFingerprint) {
        throw new WorkshopTavernMutationConflictError();
      }
      this.books.set(name, entries.filter((entry) => (
        entry.name !== WORKSHOP_TAVERN_BINDING_ENTRY_NAME
        && !(this.detachDropsLedger && entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)
      )));
      return 'submitted' as const;
    });
  }

  rawFingerprintOf(name: string): string | undefined {
    const entries = this.books.get(name);
    return entries === undefined ? undefined : rawFingerprint(entries);
  }

  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
  ) {
    return fromAsync(async () => {
      this.calls.push('rebind');
      await this.onWrite?.('rebind');
      if (this.failRebind) throw new Error('fixture rebind failure');
      if (
        expectedCharacterId !== this.characterId
        || JSON.stringify(expectedBindings) !== JSON.stringify(this.bindings)
      ) throw new WorkshopTavernMutationConflictError();
      if (!this.ignoreRebind) this.bindings = structuredClone(targetBindings);
    });
  }

  deleteWorldbook(name: string, expected: WorkshopTavernWorldbookProjection) {
    return fromAsync(async () => {
      this.calls.push(`delete:${name}`);
      await this.onWrite?.(`delete:${name}`);
      if (this.rawFingerprintOf(name) !== expected.rawFingerprint) {
        throw new WorkshopTavernMutationConflictError();
      }
      this.books.delete(name);
    });
  }

  /** Rewrites a non-Workshop book's entries in place: switches and, with `entry`, content. */
  setWorldbookEntriesEnabled(
    name: string,
    changes: readonly WorkshopTavernWorldbookEnabledChange[],
    expected?: WorkshopTavernWorldbookProjection,
  ) {
    return fromAsync(async () => {
      this.calls.push(`entries:${name}`);
      await this.onWrite?.(`entries:${name}`);
      const entries = this.primaryBooks.get(name);
      if (entries === undefined || (expected !== undefined && primaryFingerprint(entries) !== expected.rawFingerprint)) {
        throw new WorkshopTavernMutationConflictError();
      }
      const byUid = new Map(changes.map((change) => [change.uid, change]));
      this.primaryBooks.set(name, entries.map((entry) => {
        const change = byUid.get(entry.uid);
        if (change === undefined) return entry;
        if (entry.enabled !== change.expectedEnabled) throw new WorkshopTavernMutationConflictError();
        return change.entry === undefined || this.keepsContentOnRewrite
          ? { ...entry, enabled: change.enabled }
          : { ...structuredClone(change.entry), enabled: change.enabled };
      }));
      return 'submitted' as const;
    });
  }

  captureCharacterRegexes(): WorkshopTavernAdapterEffect<WorkshopTavernCharacterRegexCapture> {
    return fromAsync(async () => {
      const regexes = structuredClone(this.regexes);
      const byId = new Map<string, { regex: WorkshopTavernObservedRegexV1; raw: WorkshopTavernObservedRegexV1 } | null>();
      for (const regex of regexes) byId.set(regex.id, byId.has(regex.id) ? null : { regex, raw: regex });
      return {
        byId,
        target: { sessionIndex: 1, avatar: this.characterId },
        rawRegexes: structuredClone(this.regexes),
        regexes,
        unusableItems: [],
      };
    });
  }

  mutateCharacterRegexes(mutation: WorkshopTavernCharacterRegexMutation) {
    return fromAsync(async () => {
      this.calls.push('regexes');
      await this.onWrite?.('regexes');
      if (mutation.capture.target.avatar !== this.characterId || !sameJson(this.regexes, mutation.capture.rawRegexes)) {
        throw new WorkshopTavernMutationConflictError();
      }
      const located = (expected: WorkshopTavernObservedRegexV1) => {
        const matches = this.regexes.filter(({ id }) => id === expected.id);
        if (matches.length !== 1 || !sameJson(matches[0], expected)) throw new WorkshopTavernMutationConflictError();
        return expected.id;
      };
      const removed = new Set(mutation.removals.map(({ expected }) => located(expected)));
      const updates = new Map(mutation.updates.map((update) => {
        if (update.kind === 'enabled') return [located(update.expected), { ...update.expected, enabled: update.enabled }];
        if (update.expected === null) throw new TypeError('The fixture does not add Regexes');
        return [located(update.expected), this.keepsContentOnRewrite ? update.expected : update.regex];
      }));
      this.regexes = this.regexes.flatMap((regex) => (
        removed.has(regex.id) ? [] : [structuredClone(updates.get(regex.id) ?? regex)]
      ));
    });
  }

  captureCharacterScripts(options?: Readonly<{ compareActive?: boolean }>) {
    return fromAsync(async (): Promise<WorkshopTavernCharacterScriptCapture | null> => {
      if (this.scripts === null) return null;
      const rawTrees = structuredClone(this.scripts);
      const report = inspectTavernHelperScriptTreesV1(rawTrees);
      if (report === null) throw new TypeError('Fixture scripts are not a collection');
      return {
        ...report,
        target: { sessionIndex: 1, avatar: this.characterId },
        rawTrees,
        hostScriptIds: [],
        hostScriptIdsComplete: true,
        synchronized: true,
        containerWritable: true,
        ...(options?.compareActive === true && { activeMatchesStored: true }),
      };
    });
  }

  mutateCharacterScripts(mutation: WorkshopTavernCharacterScriptMutation) {
    return fromAsync(async () => {
      this.calls.push('scripts');
      await this.onWrite?.('scripts');
      if (
        this.scripts === null
        || mutation.target.avatar !== this.characterId
        || !sameJson(this.scripts, mutation.expectedRawTrees)
      ) throw new WorkshopTavernMutationConflictError();
      const topLevel = (id: string) => this.scripts!.findIndex((item) => (
        typeof item === 'object' && item !== null && (item as { type?: unknown }).type === 'script'
        && (item as { id?: unknown }).id === id
      ));
      const removed = new Set(mutation.removals);
      for (const id of removed) if (topLevel(id) === -1) throw new WorkshopTavernMutationConflictError();
      const scripts = [...this.scripts];
      for (const update of mutation.updates) {
        if (update.kind === 'enabled') {
          const index = topLevel(update.id);
          if (index === -1) throw new WorkshopTavernMutationConflictError();
          scripts[index] = { ...scripts[index] as object, enabled: update.enabled };
          continue;
        }
        const index = topLevel(update.script.id);
        if ((index === -1) === update.existing) throw new WorkshopTavernMutationConflictError();
        const written = this.keepsContentOnRewrite && index !== -1
          ? scripts[index]
          : { type: 'script', ...structuredClone(update.script) };
        if (index === -1) scripts.push(written);
        else scripts[index] = written;
      }
      this.scripts = scripts.filter((item) => !removed.has((item as { id?: unknown }).id as string));
    });
  }

  // Installation maintenance uses only the read and mutation methods above.
  replaceWorldbook(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('unused');
    });
  }
  readCharacterRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('unused');
    });
  }
  readGlobalRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('unused');
    });
  }
  readPresetRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('unused');
    });
  }
  readEnvironment(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
      throw new Error('unused');
    });
  }
}

export type FrameBody = WorkshopTavernFrameMessage extends infer Message
  ? Message extends WorkshopTavernFrameMessage
    ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
    : never
  : never;

export function frame() {
  return { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce } as const;
}

export async function connect(
  adapter: WorkshopTavernAdapter,
  options: Readonly<{ coreCardSource?: WorkshopTavernCoreCardSource }> = {},
) {
  let next = 0;
  const controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify: () => fromAsync(async () => { throw new Error('unused'); }) },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++next).padStart(8, '0')}`,
    ...options,
  });
  const emitted: WorkshopTavernHostMessage[] = [];
  const emit = (message: WorkshopTavernHostMessage) => {
    emitted.push(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(message)).data);
  };
  const send = async (message: FrameBody) => {
    await controller.handle({ ...frame(), ...message } as WorkshopTavernFrameMessage, emit);
    return emitted.at(-1)!;
  };
  const ready = await send({ type: 'handshake', actionId: 'connect_0123456789', capabilities: { pageOwnedChrome: true } });
  expect(ready).toMatchObject({ type: 'ready', capabilities: { installationMaintenance: true } });
  const inspect = async (actionId = 'action_inspect_0001') => {
    const message = await send({ type: 'inspect-installations', actionId });
    if (message.type !== 'installations') throw new TypeError(`Expected installations, got ${JSON.stringify(message)}`);
    return message.inspection;
  };
  function apply(prepared: { previewId: string; planHash: string }, actionId: string) {
    return send({ type: 'apply-maintenance', actionId, previewId: prepared.previewId, planHash: prepared.planHash });
  }
  return { controller, emitted, emit, send, inspect, apply };
}
