import {
  mapCharacterPoolSlots,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolLegacyReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopTavernRegexEnabledFromDisabled } from '@daoyuan/domain/tavern';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { thrownAsFailure } from '../shared/host-effect';
import type { LegacyCharacterSelection, RuntimeCharacterSeed, WorkshopCharacterEntry } from './content';

/**
 * Generated character-pool Regex replace placeholders after World Info has
 * been scanned, so the names they insert cannot activate entries by
 * themselves. Before each generation's scan, this selects once, supplies the
 * effective slots' names, plus an authored key for an entry not keyed by its
 * name, as scan-only input, and keeps that selection for the Regex calls of
 * the same generation.
 */

type Subscription = Readonly<{ stop(): void }>;

/** Tavern Helper's own `generate`/`generateRaw` lifecycle events, by generation ID. */
type HelperGenerationEvent = 'requested' | 'started' | 'ended';

type CharacterPoolGenerationBridge = Readonly<{
  onChatChanged(listener: () => void): Subscription;
  onGenerationStart(
    listener: (type: string, dryRun: boolean, generating: boolean) => Promise<void>,
  ): Subscription;
  /** Older bridges call the listener without the ID Tavern Helper gives a stop. */
  onGenerationEnd(listener: (stoppedGenerationId?: string) => void): Subscription;
  onHelperGeneration?(listener: (event: HelperGenerationEvent, generationId: string) => void): Subscription;
  onWorldInfoActivated?(listener: (entries: unknown) => void): Subscription;
  readCharacterPoolGeneration(): unknown;
  setCharacterPoolScanInput(text: string | null): void;
}>;

export type CharacterPoolPreparation = Readonly<{
  /** Sequential signed template calls share one directory refresh per live generation. */
  claimDirectoryRefresh(): boolean;
  /** The selection prepared for this generation, when the seed belongs to it. */
  retained(seed: unknown): LegacyCharacterSelection | undefined;
  stop(): void;
}>;

// SillyTavern regex_placement.WORLD_INFO.
const WORLD_INFO_PLACEMENT = 5;

// Helper requests that fail emit no end, so only the latest few are remembered.
const REMEMBERED_HELPER_GENERATIONS = 64;

// These rewrite the last message, which the next appending generation also
// sees as its last message; separate seeds keep that turn from repeating names.
const REWRITING_GENERATION_TYPES = new Set(['regenerate', 'swipe', 'continue']);

const generationStateSchema = z.object({
  chatId: z.string().min(1),
  lastMessageId: z.number().int(),
  regexExecutionAllowed: z.boolean(),
  regexes: z.array(z.unknown()),
}).nullable();

const tavernRegexSchema = z.object({
  replaceString: z.string(),
  disabled: z.unknown().optional(),
  promptOnly: z.boolean().optional(),
  placement: z.array(z.number()),
});

const activatedEntrySchema = z.object({
  world: z.string(),
  uid: z.number().int().nonnegative(),
  content: z.string(),
});

/**
 * Why a generation goes on without a confirmed selection: its Regex carry
 * templates of several cores, or World Info reported entries this runtime
 * cannot read.
 */
export class CharacterPoolDegradedError extends Error {
  readonly _tag = 'CharacterPoolDegradedError';

  constructor(
    readonly reason: 'core-versions-conflict' | 'activated-entries-invalid',
    readonly facts: Readonly<Record<string, unknown>>,
    options?: ErrorOptions,
  ) {
    super(`Character pool preparation is degraded: ${reason}`, options);
    this.name = 'CharacterPoolDegradedError';
  }
}

function confirmedSelection(
  selection: LegacyCharacterSelection,
  characters: readonly WorkshopCharacterEntry[],
  activated: readonly z.infer<typeof activatedEntrySchema>[],
): LegacyCharacterSelection {
  if (characters.length === 0) return selection;
  return mapCharacterPoolSlots(({ slot }, index) => {
    const name = selection[index]!;
    const sources = characters.filter((entry) => entry.displayName === name);
    return sources.length === 0 || sources.some((source) => activated.some((entry) => (
      entry.world === source.worldbookName && entry.uid === source.uid
    ))) ? name : `[${slot}]`;
  });
}

// Cards that installed an earlier template keep its bytes, so those count too.
const slotByReplaceString = new Map(
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions.flatMap((coreVersion) => (
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.flatMap((_, slotIndex) => (
      workshopCharacterPoolLegacyReplaceStrings(coreVersion, slotIndex)
        .map((replaceString) => [replaceString, { coreVersion, slotIndex }] as const)
    ))
  )),
);

/**
 * Finds the enabled World Info Regex carrying the reviewed Workshop body,
 * which the character-pool DLC patches into the card's slot Regex. The host
 * formats World Info as prompt text, so only Regex that alter the prompt run
 * there. Native switches and bodies an earlier implementation switch left all
 * show up here; an edited body is not recognized.
 */
export function effectiveCharacterPoolSlots(
  regexes: readonly unknown[],
):
  | Readonly<{ status: 'ready'; coreVersion: string; slotIndexes: readonly number[] }>
  | Readonly<{ status: 'none' }>
  | Readonly<{ status: 'conflict'; coreVersions: readonly string[] }> {
  const coreVersions = new Set<string>();
  const slotIndexes = new Set<number>();
  for (const value of regexes) {
    const regex = tavernRegexSchema.safeParse(value);
    if (
      !regex.success
      || !workshopTavernRegexEnabledFromDisabled(regex.data.disabled)
      || regex.data.promptOnly !== true
      || !regex.data.placement.includes(WORLD_INFO_PLACEMENT)
    ) {
      continue;
    }
    const slot = slotByReplaceString.get(regex.data.replaceString);
    if (slot === undefined) continue;
    coreVersions.add(slot.coreVersion);
    slotIndexes.add(slot.slotIndex);
  }
  const [coreVersion] = coreVersions;
  if (coreVersion === undefined) return { status: 'none' };
  if (coreVersions.size > 1) return { status: 'conflict', coreVersions: [...coreVersions].sort() };
  return Object.freeze({
    status: 'ready',
    coreVersion,
    slotIndexes: Object.freeze([...slotIndexes].sort((left, right) => left - right)),
  });
}

function generationBridge(bridge: unknown): CharacterPoolGenerationBridge | null {
  if (typeof bridge !== 'object' || bridge === null) return null;
  const candidate = bridge as Partial<Record<keyof CharacterPoolGenerationBridge, unknown>>;
  return typeof candidate.onChatChanged === 'function'
    && typeof candidate.onGenerationStart === 'function'
    && typeof candidate.onGenerationEnd === 'function'
    && typeof candidate.readCharacterPoolGeneration === 'function'
    && typeof candidate.setCharacterPoolScanInput === 'function'
    ? bridge as CharacterPoolGenerationBridge
    : null;
}

/**
 * Subscribes the preparation to a lifecycle bridge. Older bridges without the
 * generation capabilities return null and keep the unprepared behavior.
 */
export function connectCharacterPoolPreparation(
  bridge: unknown,
  select: (seed: RuntimeCharacterSeed) => Effect.Effect<LegacyCharacterSelection | null, unknown>,
  scanTerms: (names: readonly string[], slotIndexes: readonly number[], coreVersion: string) => readonly string[],
  /** Without an operation, the failure interrupted the preparation itself. */
  report: (error: unknown, operation?: 'character pool release') => void,
  characterEntries: (names: readonly string[]) => readonly WorkshopCharacterEntry[],
  /** Runs each preparation the host's generation start waits for. */
  runner: EffectRunner = liveRunner,
): CharacterPoolPreparation | null {
  const host = generationBridge(bridge);
  if (host === null) return null;
  let retained: {
    chatId: string;
    coreVersion: string;
    selection: LegacyCharacterSelection;
    candidates: LegacyCharacterSelection;
    characters: readonly WorkshopCharacterEntry[];
  } | null = null;
  // Every start and clear supersedes a preparation that is still selecting.
  let epoch = 0;
  let directoryRefresh: 'available' | 'used' | undefined;
  let stopped = false;

  const discard = (): void => {
    directoryRefresh = undefined;
    retained = null;
    host.setCharacterPoolScanInput(null);
  };
  const reset = (): void => {
    epoch += 1;
    discard();
  };
  const clear = (): void => {
    try {
      reset();
    } catch (error) {
      report(error);
    }
  };

  // Tavern Helper requests by ID, with the epochs at which each was requested
  // and its response started. Helper awaits GENERATION_AFTER_COMMANDS between
  // the two, so the preparation its own start made has an epoch after the
  // first and no later than the second. Any later start or clear moves the
  // epoch on, and the request's end then leaves that newer state alone. Helper
  // before 4.10 sends no request event, so only the response start brackets it.
  type HelperGeneration = { requested?: number; started?: number; stopped?: true };
  const helperGenerations = new Map<string, HelperGeneration>();
  const remember = (generationId: string, generation: HelperGeneration): void => {
    helperGenerations.delete(generationId);
    helperGenerations.set(generationId, generation);
    if (helperGenerations.size > REMEMBERED_HELPER_GENERATIONS) {
      const [oldest] = helperGenerations.keys();
      helperGenerations.delete(oldest!);
    }
  };
  /** Whether the live preparation is the one this Helper request's own start made. */
  const owns = ({ requested, started }: HelperGeneration): boolean => (
    started === undefined
      ? requested !== undefined && epoch > requested
      : epoch === started && (requested === undefined || started > requested)
  );
  const helperGeneration = (event: HelperGenerationEvent, generationId: string): void => {
    if (stopped) return;
    const generation = helperGenerations.get(generationId);
    if (event === 'requested') {
      remember(generationId, { requested: epoch });
    } else if (event === 'started' && generation?.stopped !== true) {
      remember(generationId, { ...generation, started: epoch });
    } else if (generation !== undefined) {
      // A silent request ends with Helper's own event and no native one. A
      // request stopped before its response still runs its start, then fails
      // without any end, so its response start ends it here.
      helperGenerations.delete(generationId);
      if (owns(generation)) clear();
    }
  };
  const end = (stoppedGenerationId?: unknown): void => {
    const id = typeof stoppedGenerationId === 'string' ? stoppedGenerationId : undefined;
    const generation = id === undefined ? undefined : helperGenerations.get(id);
    // Native ends and stops, and stops of Helper requests not seen starting,
    // end whatever is prepared.
    if (id === undefined || generation === undefined) {
      clear();
      return;
    }
    if (owns(generation)) clear();
    if (generation.started === undefined) {
      // Still assembling: its start may come after the stop.
      remember(id, { requested: epoch, stopped: true });
    } else {
      helperGenerations.delete(id);
    }
  };
  const prepare = Effect.fn('tavern.character-pool.prepare')(function* (
    type: string,
    dryRun: boolean,
    generating: boolean,
  ): Effect.fn.Return<void, unknown> {
    if (stopped) return;
    if (dryRun) {
      // Dry runs (token counts, previews) send nothing and Prompt Template
      // does not evaluate them; one inside a live request keeps its
      // preparation. A request that exits during preflight never ends, so a
      // dry run outside one discards what it left, without superseding a
      // start that is still selecting.
      if (!generating) discard();
      return;
    }
    // A failed request may never end, so each generation starts clean.
    reset();
    directoryRefresh = 'available';
    const current = epoch;
    const state = generationStateSchema.parse(host.readCharacterPoolGeneration());
    if (state === null || !state.regexExecutionAllowed) return;
    const slots = effectiveCharacterPoolSlots(state.regexes);
    if (slots.status === 'none') return;
    if (slots.status === 'conflict') {
      report(new CharacterPoolDegradedError('core-versions-conflict', { coreVersions: slots.coreVersions }));
      return;
    }
    const selection = yield* select({
      coreVersion: slots.coreVersion,
      chatId: state.chatId,
      turn: state.lastMessageId * 2 + (REWRITING_GENERATION_TYPES.has(type) ? 1 : 0),
    });
    if (selection === null || current !== epoch) return;
    const characters = characterEntries(selection);
    retained = {
      chatId: state.chatId,
      coreVersion: slots.coreVersion,
      candidates: selection,
      characters,
      // A selected MOD name is only usable after its own entry was accepted.
      selection: confirmedSelection(selection, characters, []),
    };
    const input = scanTerms(selection, slots.slotIndexes, slots.coreVersion).join('\n');
    host.setCharacterPoolScanInput(input || null);
  }, thrownAsFailure, Effect.catch((error) => Effect.sync(() => {
    // The scan input is written last, so a failure leaves none behind.
    retained = null;
    report(error);
  })));
  // The host waits for this Promise before it scans World Info.
  const start = (type: string, dryRun: boolean, generating: boolean): Promise<void> => (
    runPromise(prepare(type, dryRun, generating), { runner })
  );

  const subscriptions: Subscription[] = [];
  try {
    subscriptions.push(
      host.onGenerationStart(start),
      host.onGenerationEnd(end),
      host.onChatChanged(clear),
    );
    if (host.onHelperGeneration) {
      subscriptions.push(host.onHelperGeneration(helperGeneration));
    }
    if (host.onWorldInfoActivated) {
      subscriptions.push(host.onWorldInfoActivated((entries) => {
        if (retained === null) return;
        const rows: readonly unknown[] = Array.isArray(entries) ? entries : [entries];
        const readable = rows.flatMap((entry) => activatedEntrySchema.safeParse(entry).data ?? []);
        if (readable.length < rows.length) {
          report(new CharacterPoolDegradedError('activated-entries-invalid', { invalid: rows.length - readable.length }));
        }
        // An entry that renders to nothing puts no character in the prompt.
        const activated = readable.filter(({ content }) => content.trim() !== '');
        retained.selection = confirmedSelection(retained.candidates, retained.characters, activated);
      }));
    }
  } catch (error) {
    subscriptions.forEach((subscription) => subscription.stop());
    throw error;
  }

  return Object.freeze({
    claimDirectoryRefresh() {
      if (directoryRefresh === 'used') return false;
      if (directoryRefresh === 'available') directoryRefresh = 'used';
      return true;
    },
    retained(seed: unknown): LegacyCharacterSelection | undefined {
      if (retained === null || typeof seed !== 'object' || seed === null) {
        return undefined;
      }
      const { chatId, coreVersion } = seed as Partial<RuntimeCharacterSeed>;
      return chatId === retained.chatId && coreVersion === retained.coreVersion
        ? retained.selection
        : undefined;
    },
    stop(): void {
      if (stopped) return;
      stopped = true;
      helperGenerations.clear();
      for (const subscription of subscriptions) {
        try {
          subscription.stop();
        } catch (error) {
          // Keep releasing the remaining host resources; a listener left behind may still clear the scan input.
          report(error, 'character pool release');
        }
      }
      try {
        reset();
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A host without extension prompts has no scan input to clear, and a replaced bridge that is already gone leaves its key for the next one to clear at start.
      } catch {
        // The preparation is stopped either way.
      }
    },
  });
}
