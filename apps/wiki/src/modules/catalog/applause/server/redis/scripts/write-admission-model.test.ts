import { describe, expect, it } from 'vitest';
import {
  SOURCE_OFFSETS,
  applyPeerDeltaStage,
  commitSliding,
  consumeSliding,
  currentValueAt,
  decideAccountDayAdmission,
  decideCharacterDayAdmission,
  makeSourceState,
  precheckCharacterCountFields,
  prepareSliding,
  simulatePostHmgetAdmission,
} from './write-admission-model';
import { APPLAUSE_WRITE_SCRIPT } from './write';

describe('write admission model (account natural day)', () => {
  it.each([
    [190, 20, { kind: 'applied', appliedDelta: 210 }],
    [199, 100, { kind: 'applied', appliedDelta: 299 }],
    [199, 101, { kind: 'invalid' }],
    [200, 1, { kind: 'denied', appliedDelta: 200 }],
    [399, 1, { kind: 'denied', appliedDelta: 399 }],
    [400, 1, { kind: 'invalid' }],
  ] as const)('decides %i + %i with whole-batch soft admission', (used, batch, expected) => {
    expect(decideAccountDayAdmission(used, batch)).toEqual(expected);
  });

  it('stays aligned with the production threshold and terminal bound', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toContain(
      'if account_applied_delta(account) >= ACCOUNT_THRESHOLD',
    );
    expect(APPLAUSE_WRITE_SCRIPT).toContain('account_applied_delta(account) + total_delta');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('ACCOUNT_MAX_APPLIED');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('local MAX_BATCH_DELTA = 100');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('if total_delta > MAX_BATCH_DELTA');
  });
});

describe('write admission model (character natural day)', () => {
  it.each([
    [70, 20, { kind: 'applied', appliedDelta: 90 }],
    [79, 100, { kind: 'applied', appliedDelta: 179 }],
    [80, 1, { kind: 'denied', appliedDelta: 80 }],
    [179, 1, { kind: 'denied', appliedDelta: 179 }],
    [180, 1, { kind: 'invalid' }],
  ] as const)('decides %i + %i with whole-batch soft admission', (used, batch, expected) => {
    expect(decideCharacterDayAdmission(used, batch)).toEqual(expected);
  });

  it('checks every requested character before limiter and count mutations', () => {
    expect(APPLAUSE_WRITE_SCRIPT).toContain(
      'character_applied_delta(account, character_ids[pair_index]) >= CHARACTER_THRESHOLD',
    );
    expect(APPLAUSE_WRITE_SCRIPT.indexOf('if account_applied_delta(account) >= ACCOUNT_THRESHOLD'))
      .toBeLessThan(APPLAUSE_WRITE_SCRIPT.indexOf('local raw_source'));
  });
});

describe('write admission model (peer delta stage)', () => {
  const nowMs = 1_000_000; // mid-bucket for 10s / 10m / 24h

  /**
   * Provider Redis peer cases (`repository.provider.test.ts`) bind this oracle to live
   * Lua EVAL. Keep both in sync when changing write-script peer admission.
   */

  it('does not charge longer peers when the 10s delta window denies', () => {
    const initial = makeSourceState({
      nowMs,
      writeCurrent: 0,
      delta10sCurrent: 300,
      delta10mCurrent: 0,
      delta24hCurrent: 0,
    });
    // Prior stage: source write consume (allowed → charged).
    const write = consumeSliding(initial, SOURCE_OFFSETS.write, nowMs, 10_000, 1, 24);
    expect(write.kind).toBe('allowed');
    expect(currentValueAt(initial, SOURCE_OFFSETS.write)).toBe(1);

    const decision = applyPeerDeltaStage(initial, nowMs, 1, undefined, nowMs);
    expect(decision.kind).toBe('denied');
    if (decision.kind !== 'denied') return;

    expect(currentValueAt(decision.state, SOURCE_OFFSETS.write)).toBe(1);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10s)).toBe(300);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10m)).toBe(0);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta24h)).toBe(0);
  });

  it('does not charge an earlier peer that would allow when a later peer denies', () => {
    // Historical bug: sequential consume charged 10s (allow) then 10m denied,
    // still persisting the 10s charge. prepare-all must leave 10s at 0.
    const initial = makeSourceState({
      nowMs,
      writeCurrent: 0,
      delta10sCurrent: 0,
      delta10mCurrent: 3_000,
      delta24hCurrent: 0,
    });
    const write = consumeSliding(initial, SOURCE_OFFSETS.write, nowMs, 10_000, 1, 24);
    expect(write.kind).toBe('allowed');

    // Under old sequential consume, prepare/allow on 10s would charge +1 here.
    const earlyAlone = prepareSliding(
      [...initial],
      SOURCE_OFFSETS.delta10s,
      nowMs,
      10_000,
      1,
      300,
    );
    expect(earlyAlone.kind).toBe('allowed');

    const decision = applyPeerDeltaStage(initial, nowMs, 1, undefined, nowMs);
    expect(decision.kind).toBe('denied');
    if (decision.kind !== 'denied') return;

    expect(currentValueAt(decision.state, SOURCE_OFFSETS.write)).toBe(1);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10s)).toBe(0);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10m)).toBe(3_000);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta24h)).toBe(0);
  });

  it('charges every peer window only when all peers allow', () => {
    const initial = makeSourceState({
      nowMs,
      writeCurrent: 1,
      delta10sCurrent: 10,
      delta10mCurrent: 20,
      delta24hCurrent: 30,
    });
    const decision = applyPeerDeltaStage(initial, nowMs, 5);
    expect(decision.kind).toBe('allowed');
    if (decision.kind !== 'allowed') return;

    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10s)).toBe(15);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta10m)).toBe(25);
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.delta24h)).toBe(35);
    // Prior-stage write untouched by peer stage.
    expect(currentValueAt(decision.state, SOURCE_OFFSETS.write)).toBe(1);
  });

  it('prepareSliding never charges; commitSliding is the only charge', () => {
    const state = makeSourceState({ nowMs, delta10sCurrent: 0 });
    const prepared = prepareSliding(state, SOURCE_OFFSETS.delta10s, nowMs, 10_000, 7, 300);
    expect(prepared.kind).toBe('allowed');
    expect(currentValueAt(state, SOURCE_OFFSETS.delta10s)).toBe(0);
    commitSliding(state, SOURCE_OFFSETS.delta10s, 7);
    expect(currentValueAt(state, SOURCE_OFFSETS.delta10s)).toBe(7);
  });

  it('stays aligned with the production Lua peer stage entry points', () => {
    // Secondary structural guard — behavioral coverage is above + provider tests.
    expect(APPLAUSE_WRITE_SCRIPT).toContain('local function prepare_sliding');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('local function commit_sliding');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('prepare_sliding(\n  source, 6, now, 10000');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('prepare_sliding(\n  source, 10, now, 600000');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('prepare_sliding(\n  source, 14, now, 86400000');
    expect(APPLAUSE_WRITE_SCRIPT).toContain('commit_sliding(source, 6, total_delta)');
    expect(APPLAUSE_WRITE_SCRIPT).not.toContain('inspect_sliding');
  });
});

describe('write admission model (count precheck / no limiter persist)', () => {
  const nowMs = 1_000_000;
  const global = { bucket: Math.floor(nowMs / 60_000), writes: 0, deltas: 0 };

  it('rejects corrupt stored counts without treating precheck as success', () => {
    expect(precheckCharacterCountFields(['-1', 0, 0, 0, 8], [2])).toBe(false);
    expect(precheckCharacterCountFields([0, 0, 0, 0, 0], [1])).toBe(true);
    expect(precheckCharacterCountFields(
      [Number.MAX_SAFE_INTEGER, 0, 0, 0, 0],
      [1],
    )).toBe(false);
  });

  it('corrupt count → FAILURE leaves source and global uncharged (no persist)', () => {
    const source = makeSourceState({ nowMs });
    const result = simulatePostHmgetAdmission({
      source,
      global,
      nowMs,
      totalDelta: 2,
      sourceWriteLimit: 24,
      storedCountFields: ['-1', 0, 0, 0, 8],
      deltas: [2],
    });

    expect(result).toEqual({
      kind: 'failure',
      wouldPersist: false,
      source,
      global,
    });
    // Local source snapshot unchanged — source-write charge was discarded.
    expect(currentValueAt(result.source, SOURCE_OFFSETS.write)).toBe(0);
    expect(result.global.writes).toBe(0);
    expect(result.global.deltas).toBe(0);
  });

  it('healthy counts allow limiter stages to charge and mark persist', () => {
    const source = makeSourceState({ nowMs });
    const result = simulatePostHmgetAdmission({
      source,
      global,
      nowMs,
      totalDelta: 1,
      sourceWriteLimit: 24,
      storedCountFields: [0, 0, 0, 0, 0],
      deltas: [1],
    });
    expect(result.kind).toBe('applied');
    expect(result.wouldPersist).toBe(true);
    if (result.kind !== 'applied') return;
    expect(currentValueAt(result.source, SOURCE_OFFSETS.write)).toBe(1);
    expect(currentValueAt(result.source, SOURCE_OFFSETS.delta10s)).toBe(1);
    expect(result.global.writes).toBe(1);
    expect(result.global.deltas).toBe(1);
  });
});
