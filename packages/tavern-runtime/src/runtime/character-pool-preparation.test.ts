import { describe, expect, it, vi } from 'vitest';
import {
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  connectCharacterPoolPreparation,
  effectiveCharacterPoolSlots,
} from './character-pool-preparation';

const SELECTION = Object.freeze(['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛'] as const);

type GenerationStart = (type: string, dryRun: boolean, generating: boolean) => Promise<void>;

function generatedRegex(
  coreVersion: string,
  slotIndex: number,
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    id: `regex-${coreVersion}-${slotIndex}`,
    scriptName: `slot ${slotIndex}`,
    findRegex: '\\[RANDOM_NPC\\]',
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
    end: undefined as (() => void) | undefined,
    chat: undefined as (() => void) | undefined,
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
    onGenerationEnd(listener: () => void) {
      listeners.end = listener;
      return subscription('end');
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
) {
  const preparation = connectCharacterPoolPreparation(
    host,
    select as Parameters<typeof connectCharacterPoolPreparation>[1],
    scanTerms,
    report,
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
    ])).toEqual({ coreVersion: '5.3.0', slotIndexes: [1, 6] });
  });

  it('recognizes cards that installed an earlier replacement', () => {
    const [superseded] = workshopCharacterPoolSupersededReplaceStrings('5.4.2', 3);
    expect(superseded).toBeDefined();
    expect(superseded).not.toBe(workshopCharacterPoolReplaceString('5.4.2', 3));

    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.4.2', 1),
      generatedRegex('5.4.2', 3, { replaceString: superseded }),
    ])).toEqual({ coreVersion: '5.4.2', slotIndexes: [1, 3] });
  });

  it('prepares nothing without slots or with more than one core version', () => {
    expect(effectiveCharacterPoolSlots([])).toBeNull();
    expect(effectiveCharacterPoolSlots([
      generatedRegex('5.3.0', 0),
      generatedRegex('5.4.2', 1),
    ])).toBeNull();
    expect(effectiveCharacterPoolSlots([
      generatedRegex('9.9.9', 0),
    ])).toBeNull();
  });
});

describe('character-pool generation preparation', () => {
  it('keeps an older lifecycle bridge unprepared', () => {
    const { host } = generationHost();
    const { onGenerationEnd: _omitted, ...olderBridge } = host;
    expect(connectCharacterPoolPreparation(olderBridge, vi.fn(), vi.fn(), vi.fn())).toBeNull();
  });

  it('scans the effective names and reuses the same selection for the generation', async () => {
    const { host, listeners } = generationHost();
    const select = vi.fn(async () => SELECTION);
    const preparation = connect(host, select);

    await listeners.start?.('normal', false, false);

    expect(select).toHaveBeenCalledWith({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 8 });
    expect(host.scanInput).toBe('甲\n戊');
    expect(preparation.retained({ coreVersion: '5.4.2', chatId: 'chat-1', turn: 5 }))
      .toBe(SELECTION);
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

    expect(scanTerms).toHaveBeenCalledWith(['甲', '戊']);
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
      .toBe(SELECTION);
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
      .toBe(SELECTION);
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
        expect(listeners).toEqual({ start: undefined, end: undefined, chat: undefined });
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
