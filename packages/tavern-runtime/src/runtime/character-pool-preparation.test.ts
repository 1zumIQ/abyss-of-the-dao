import { describe, expect, it, vi } from 'vitest';
import { workshopCharacterPoolReplaceString } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  connectCharacterPoolPreparation,
  effectiveCharacterPoolSlots,
} from './character-pool-preparation';
import { fromAsync } from '../shared/__fixtures__/from-async';
import type { LegacyCharacterSelection } from './content';

const SELECTION = Object.freeze(['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛'] as const);

type GenerationStart = (type: string, dryRun: boolean, generating: boolean) => Promise<void>;
type HelperGenerationEvent = 'requested' | 'started' | 'ended';

function generatedRegex(
  coreVersion: string,
  slotIndex: number,
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
    placement: [5],
    disabled: false,
    promptOnly: true,
    ...overrides,
  };
}

function generationHost(
  state: Readonly<Record<string, unknown>> | null = {
    chatId: 'chat-1',
    lastMessageId: 4,
    regexExecutionAllowed: true,
    regexes: [generatedRegex('5.4.2', 0), generatedRegex('5.4.2', 4)],
  },
) {
  const listeners = {
    start: undefined as GenerationStart | undefined,
    end: undefined as ((stoppedGenerationId?: string) => void) | undefined,
    helper: undefined as ((event: HelperGenerationEvent, generationId: string) => void) | undefined,
    chat: undefined as (() => void) | undefined,
    activated: undefined as ((entries: unknown) => void) | undefined,
  };
  const subscription = (key: keyof typeof listeners) => ({
    stop: () => {
      listeners[key] = undefined;
    },
  });
  const host = {
    scanInput: null as string | null,
    readCharacterPoolGeneration: vi.fn(() => state),
    setCharacterPoolScanInput(text: string | null) {
      host.scanInput = text;
    },
    onGenerationStart(listener: GenerationStart) {
      listeners.start = listener;
      return subscription('start');
    },
    onGenerationEnd(listener: (stoppedGenerationId?: string) => void) {
      listeners.end = listener;
      return subscription('end');
    },
    onHelperGeneration(listener: (event: HelperGenerationEvent, generationId: string) => void) {
      listeners.helper = listener;
      return subscription('helper');
    },
    onWorldInfoActivated(listener: (entries: unknown) => void) {
      listeners.activated = listener;
      return subscription('activated');
    },
    onChatChanged(listener: () => void) {
      listeners.chat = listener;
      return subscription('chat');
    },
  };
  return { host, listeners };
}

function connect(
  host: unknown,
  select: (seed: unknown) => Promise<readonly string[] | null> = async () => SELECTION,
  report: (error: unknown) => void = () => undefined,
  scanTerms: (names: readonly string[]) => readonly string[] = (names) => names,
  characterEntries: Parameters<typeof connectCharacterPoolPreparation>[4] = () => [],
) {
  const preparation = connectCharacterPoolPreparation(
    host,
    (seed) => fromAsync(() => select(seed) as Promise<LegacyCharacterSelection | null>),
    (names, slots) => scanTerms(slots.map((slot) => names[slot]!)),
    report,
    characterEntries,
  );
  if (preparation === null) throw new TypeError('Expected a preparation');
  return preparation;
}

describe('effective character-pool slots', () => {
  it('recognizes only enabled prompt World Info Regex with the generated replacement', () => {
    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.3.0', 6),
      generatedRegex('5.3.0', 1),
      generatedRegex('5.3.0', 0, { promptOnly: false }),
      generatedRegex('5.3.0', 7, { promptOnly: undefined }),
      generatedRegex('5.3.0', 2, { disabled: true }),
      generatedRegex('5.3.0', 3, { placement: [2] }),
      generatedRegex('5.3.0', 4, { replaceString: '{{random::甲::乙}}' }),
      generatedRegex('5.3.0', 5, {
        replaceString: `${workshopCharacterPoolReplaceString('5.3.0', 5)} `,
      }),
      'not a Regex',
    ])).toEqual({ status: 'ready', coreVersion: '5.3.0', slotIndexes: [1, 6] });
  });

  it('reads a stored switch as SillyTavern does: only a truthy one stops the Regex', () => {
    const { disabled: _disabled, ...withoutSwitch } = generatedRegex('5.3.0', 5);
    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.3.0', 0, { disabled: null }),
      generatedRegex('5.3.0', 1, { disabled: 0 }),
      generatedRegex('5.3.0', 2, { disabled: undefined }),
      withoutSwitch,
      generatedRegex('5.3.0', 3, { disabled: 1 }),
      generatedRegex('5.3.0', 4, { disabled: 'yes' }),
    ])).toEqual({ status: 'ready', coreVersion: '5.3.0', slotIndexes: [0, 1, 2, 5] });
  });

  it('recognizes cards that installed an earlier replacement', () => {
    const superseded = "<%= (await window.parent.__DaoyuanWorkshopRuntime__.characters.randLegacy({ coreVersion: '5.4.2', chatId, turn: lastMessageId }))?.[3] ?? '' %>";

    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.4.2', 1),
      generatedRegex('5.4.2', 3, { replaceString: superseded }),
    ])).toEqual({ status: 'ready', coreVersion: '5.4.2', slotIndexes: [1, 3] });
  });

  it('prepares nothing without slots or with more than one core version', () => {
    expect(effectiveCharacterPoolSlots([])).toEqual({ status: 'none' });
    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.3.0', 0),
      generatedRegex('5.4.2', 1),
    ])).toEqual({ status: 'conflict', coreVersions: ['5.3.0', '5.4.2'] });
    expect(effectiveCharacterPoolSlots([
      generatedRegex('9.9.9', 0),
    ])).toEqual({ status: 'none' });
  });
});

describe('character-pool generation preparation', () => {
  it('only names MOD characters whose own nonempty entry was accepted, without rerolling', async () => {
    const { host, listeners } = generationHost();
    const select = vi.fn(async () => SELECTION);
    const preparation = connect(host, select, undefined, undefined, () => [
      { displayName: '甲', worldbookName: 'Managed', uid: 1 },
      { displayName: '戊', worldbookName: 'Managed', uid: 2 },
    ]);
    const seed = { coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 };
    await listeners.start?.('normal', false, false);
    expect(preparation.retained(seed)).toEqual([
      '[RANDOM_NPC]', '乙', '丙', '丁', '[RANDOM_BEAUTY]', '己', '庚', '辛',
    ]);

    listeners.activated?.([
      { world: 'Unrelated book', uid: 1, content: 'Same-named character' },
      { world: 'Managed', uid: 2, content: '  ' },
    ]);
    expect(preparation.retained(seed)?.[0]).toBe('[RANDOM_NPC]');
    expect(preparation.retained(seed)?.[4]).toBe('[RANDOM_BEAUTY]');

    listeners.activated?.([{ world: 'Managed', uid: 1, content: 'Accepted character lore' }]);
    expect(preparation.retained(seed)).toEqual([
      '甲', '乙', '丙', '丁', '[RANDOM_BEAUTY]', '己', '庚', '辛',
    ]);
    expect(host.scanInput).toBe('甲\n戊');
    expect(select).toHaveBeenCalledOnce();
  });

  it('keeps MOD slots empty when an older bridge cannot confirm World Info activation', async () => {
    const { host, listeners } = generationHost();
    const { onWorldInfoActivated: _omitted, ...olderBridge } = host;
    const preparation = connect(olderBridge, undefined, undefined, undefined, () => [
      { displayName: '甲', worldbookName: 'Managed', uid: 1 },
    ]);
    await listeners.start?.('normal', false, false);
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 })?.[0])
      .toBe('[RANDOM_NPC]');
  });

  it('reports Regex templates of several cores and unreadable activated entries', async () => {
    const report = vi.fn();
    const mixed = generationHost({
      chatId: 'chat-1', lastMessageId: 4, regexExecutionAllowed: true,
      regexes: [generatedRegex('5.3.0', 0), generatedRegex('5.4.2', 1)],
    });
    connect(mixed.host, undefined, report);
    await mixed.listeners.start?.('normal', false, false);
    expect(report.mock.lastCall?.[0]).toMatchObject({
      reason: 'core-versions-conflict', facts: { coreVersions: ['5.3.0', '5.4.2'] },
    });

    const { host, listeners } = generationHost();
    const preparation = connect(host, undefined, report, undefined, () => [{ displayName: '甲', worldbookName: 'Managed', uid: 1 }]);
    await listeners.start?.('normal', false, false);
    listeners.activated?.([{ world: 'Managed', uid: 1, content: 'Lore' }, { world: 'Managed', uid: '2' }]);
    expect(report.mock.lastCall?.[0]).toMatchObject({ reason: 'activated-entries-invalid', facts: { invalid: 1 } });
    // The readable entry still confirms its character.
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 })?.[0]).toBe('甲');
  });

  it('keeps an older lifecycle bridge unprepared', () => {
    const { host } = generationHost();
    const { onGenerationEnd: _omitted, ...olderBridge } = host;
    expect(connectCharacterPoolPreparation(olderBridge, vi.fn(), vi.fn(), vi.fn(), vi.fn())).toBeNull();
  });

  it('scans the effective names and reuses the same selection for the generation', async () => {
    const { host, listeners } = generationHost();
    const select = vi.fn(async () => SELECTION);
    const preparation = connect(host, select);

    await listeners.start?.('normal', false, false);

    expect(select).toHaveBeenCalledWith({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 8 });
    expect(host.scanInput).toBe('甲\n戊');
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 }))
      .toEqual(SELECTION);
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-2', turn: 4 }))
      .toBeUndefined();
    expect(preparation.retained({ coreVersion: '5.3.0', chatId: 'chat-1', turn: 4 }))
      .toBeUndefined();
  });

  it('scans the terms that activate the selected entries, not only their names', async () => {
    const { host, listeners } = generationHost();
    const scanTerms = vi.fn((names: readonly string[]) => (
      names.flatMap((name) => [name, `${name}的关键词`])
    ));
    connect(host, undefined, undefined, scanTerms);

    await listeners.start?.('normal', false, false);

    expect(host.scanInput).toBe('甲\n甲的关键词\n戊\n戊的关键词');
  });

  it('seeds rewrites of the last message apart from the next appended turn', async () => {
    const { host, listeners } = generationHost();
    const turns: unknown[] = [];
    connect(host, async (seed) => {
      turns.push((seed as { turn: number }).turn);
      return SELECTION;
    });

    await listeners.start?.('swipe', false, false);
    await listeners.start?.('normal', false, false);

    expect(turns).toEqual([9, 8]);
  });

  it.each([
    ['a dry run', true, undefined],
    ['disallowed character Regex', false, {
      chatId: 'chat-1',
      lastMessageId: 4,
      regexExecutionAllowed: false,
      regexes: [generatedRegex('5.4.2', 0)],
    }],
    ['a group chat', false, null],
    ['no effective slot', false, {
      chatId: 'chat-1',
      lastMessageId: 4,
      regexExecutionAllowed: true,
      regexes: [generatedRegex('5.4.2', 0, { disabled: true })],
    }],
  ] as const)('prepares nothing for %s', async (_case, dryRun, state) => {
    const { host, listeners } = generationHost(state);
    const select = vi.fn(async () => SELECTION);
    const preparation = connect(host, select);

    await listeners.start?.('normal', dryRun, false);

    expect(select).not.toHaveBeenCalled();
    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 4 }))
      .toBeUndefined();
  });

  it('treats a missing runtime selection as unprepared', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host, async () => null);

    await listeners.start?.('normal', false, false);

    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 4 }))
      .toBeUndefined();
  });

  it('keeps the preparation through a dry run started inside the request', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await listeners.start?.('normal', false, false);

    await listeners.start?.('normal', true, true);

    expect(host.scanInput).toBe('甲\n戊');
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 }))
      .toEqual(SELECTION);
  });

  it('discards what a request that exited during preflight left at the next dry run', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    // Offline or failed-ping exits end neither the generation nor its preparation.
    await listeners.start?.('normal', false, false);

    await listeners.start?.('normal', true, false);

    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 }))
      .toBeUndefined();
  });

  it('lets a dry run outside a request pass a start that is still selecting', async () => {
    const { host, listeners } = generationHost();
    let finish: (selection: readonly string[]) => void = () => undefined;
    const preparation = connect(host, () => new Promise((resolve) => {
      finish = resolve;
    }));

    const starting = listeners.start?.('normal', false, false);
    await listeners.start?.('normal', true, false);
    finish(SELECTION);
    await starting;

    expect(host.scanInput).toBe('甲\n戊');
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 }))
      .toEqual(SELECTION);
  });

  it.each(['end', 'chat', 'next generation', 'stop'] as const)(
    'clears the scan input and selection on %s',
    async (event) => {
      const { host, listeners } = generationHost();
      const select = vi.fn<(seed: unknown) => Promise<readonly string[] | null>>(
        async () => SELECTION,
      );
      const preparation = connect(host, select);
      await listeners.start?.('normal', false, false);
      expect(host.scanInput).not.toBeNull();

      if (event === 'end') listeners.end?.();
      if (event === 'chat') listeners.chat?.();
      if (event === 'next generation') {
        select.mockResolvedValueOnce(null);
        await listeners.start?.('normal', false, false);
      }
      if (event === 'stop') preparation.stop();

      expect(host.scanInput).toBeNull();
      expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 4 }))
        .toBeUndefined();
      if (event === 'stop') {
        expect(listeners).toEqual({
          start: undefined, end: undefined, helper: undefined, chat: undefined, activated: undefined,
        });
      }
    },
  );

  it('discards a selection that finishes after the generation was cleared', async () => {
    const { host, listeners } = generationHost();
    let finish: (selection: readonly string[]) => void = () => undefined;
    const preparation = connect(host, () => new Promise((resolve) => {
      finish = resolve;
    }));

    const starting = listeners.start?.('normal', false, false);
    listeners.end?.();
    finish(SELECTION);
    await starting;

    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 4 }))
      .toBeUndefined();
  });

  it('reports a release the bridge refuses and still releases the rest on stop', async () => {
    const { host, listeners } = generationHost();
    const failure = new TypeError('replaced bridge cannot unsubscribe');
    const report = vi.fn();
    const preparation = connect({
      ...host,
      onGenerationEnd(listener: () => void) {
        host.onGenerationEnd(listener);
        return { stop: () => { throw failure; } };
      },
    }, undefined, report);
    await listeners.start?.('normal', false, false);
    expect(host.scanInput).not.toBeNull();

    preparation.stop();

    expect(report.mock.calls).toEqual([[failure, 'character pool release']]);
    expect(host.scanInput).toBeNull();
    expect(listeners).toMatchObject({ start: undefined, helper: undefined, chat: undefined, activated: undefined });
  });

  it('reports a host read failure and leaves the generation unprepared', async () => {
    const { host, listeners } = generationHost();
    const failure = new TypeError('SillyTavern chat state is unavailable');
    host.readCharacterPoolGeneration.mockImplementation(() => {
      throw failure;
    });
    const report = vi.fn();
    const preparation = connect(host, undefined, report);

    await expect(listeners.start?.('normal', false, false)).resolves.toBeUndefined();

    expect(report).toHaveBeenCalledWith(failure);
    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 4 }))
      .toBeUndefined();
  });
});

describe('character-pool preparation across Tavern Helper requests', () => {
  const SEED = { coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 };

  /** Helper's generate/generateRaw: requested, its awaited start, then its response start. */
  async function helperRequest(
    listeners: ReturnType<typeof generationHost>['listeners'],
    generationId: string,
  ): Promise<void> {
    listeners.helper?.('requested', generationId);
    await listeners.start?.('normal', false, false);
    listeners.helper?.('started', generationId);
  }

  it('ends a silent request with its own end event, which no native end follows', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await helperRequest(listeners, 'silent');
    expect(preparation.retained(SEED)).toEqual(SELECTION);

    listeners.helper?.('ended', 'silent');

    expect(host.scanInput).toBeNull();
    expect(preparation.retained({ ...SEED, turn: 6 })).toBeUndefined();
  });

  it('ends a request on Helper before 4.10, which sends no request event', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await listeners.start?.('normal', false, false);
    listeners.helper?.('started', 'older');

    listeners.helper?.('ended', 'older');

    expect(host.scanInput).toBeNull();
    expect(preparation.retained(SEED)).toBeUndefined();
  });

  it('keeps a newer preparation when an older request ends or stops', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await helperRequest(listeners, 'first');
    await helperRequest(listeners, 'second');
    await helperRequest(listeners, 'third');

    listeners.helper?.('ended', 'first');
    listeners.end?.('second');

    expect(host.scanInput).toBe('甲\n戊');
    expect(preparation.retained(SEED)).toEqual(SELECTION);
    listeners.helper?.('ended', 'third');
    expect(host.scanInput).toBeNull();
    expect(preparation.retained(SEED)).toBeUndefined();
  });

  it('keeps a native generation that started after the request', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await helperRequest(listeners, 'silent');
    await listeners.start?.('normal', false, true);

    listeners.helper?.('ended', 'silent');

    expect(preparation.retained(SEED)).toEqual(SELECTION);
    listeners.end?.();
    expect(preparation.retained(SEED)).toBeUndefined();
  });

  it('treats repeated and unknown ends as no change to a newer preparation', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await helperRequest(listeners, 'visible');
    // A request bound to the stop button also hides it, which ends natively.
    listeners.helper?.('ended', 'visible');
    listeners.end?.();
    await helperRequest(listeners, 'next');

    listeners.helper?.('ended', 'visible');
    listeners.helper?.('ended', 'unknown');

    expect(preparation.retained(SEED)).toEqual(SELECTION);
  });

  it('clears on a stop of its own request or of a request it never saw', async () => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    await helperRequest(listeners, 'stopped');
    listeners.end?.('stopped');
    expect(host.scanInput).toBeNull();
    expect(preparation.retained(SEED)).toBeUndefined();

    await helperRequest(listeners, 'seen');
    listeners.end?.('unseen');
    expect(host.scanInput).toBeNull();
    expect(preparation.retained(SEED)).toBeUndefined();
  });

  it.each([
    ['before', false],
    ['after', true],
  ] as const)('ends a request stopped %s its start once its response starts', async (_case, startedFirst) => {
    const { host, listeners } = generationHost();
    const preparation = connect(host);
    listeners.helper?.('requested', 'stopped');
    if (startedFirst) await listeners.start?.('normal', false, false);
    // Helper still assembles a stopped request, whose response then fails silently.
    listeners.end?.('stopped');
    if (!startedFirst) await listeners.start?.('normal', false, false);
    expect(preparation.retained(SEED) === undefined).toBe(startedFirst);

    listeners.helper?.('started', 'stopped');

    expect(host.scanInput).toBeNull();
    expect(preparation.retained(SEED)).toBeUndefined();
    await listeners.start?.('normal', false, false);
    listeners.helper?.('ended', 'stopped');
    expect(preparation.retained(SEED)).toEqual(SELECTION);
  });
});
