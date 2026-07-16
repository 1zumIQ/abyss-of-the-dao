/**
 * Pure TypeScript semantic oracle for the applause write-script admission path.
 *
 * ## Production binding
 * Runtime admission is Redis Lua in `write.ts`. This module is the **single
 * TypeScript source of sliding math** used by unit tests. Provider Redis tests
 * (`repository.provider.test.ts`, `pnpm test:applause:redis`) bind the same scenarios
 * to live `EVAL` of the production Lua — required when changing write-script peer
 * or count-precheck behavior.
 *
 * ## Model ↔ Lua name map
 * | TypeScript              | Lua                         |
 * |-------------------------|-----------------------------|
 * | `prepareSliding`        | `prepare_sliding`           |
 * | `commitSliding`         | `commit_sliding`            |
 * | `consumeSliding`        | `consume_sliding`           |
 * | `normalizeSliding`      | `normalize_sliding`         |
 * | `slidingRetryAtMs`      | `sliding_retry_at`          |
 * | `applyPeerDeltaStage`   | peer prepare-all / commit   |
 * | `simulatePostHmgetAdmission` | count precheck → limiters |
 *
 * Invariants:
 * - `prepareSliding` may rewrite bucket rollover metadata; never charges counters.
 * - `commitSliding` is the only counter charge.
 * - Same-stage peer deltas: prepare all three, charge none on any deny, all on allow.
 * - Count precheck runs before post-HMGET limiter consumption; FAILURE never persists.
 */

import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_MAX_BATCH_DELTA,
} from '@/modules/catalog/applause/domain';

export const SOURCE_STATE_LENGTH = 17;

export type AccountDayDecision =
  | { kind: 'invalid' }
  | { kind: 'denied'; appliedDelta: number }
  | { kind: 'applied'; appliedDelta: number };

export type CharacterDayDecision = AccountDayDecision;

/** Pure oracle for the Lua soft batch-admission threshold. */
export function decideAccountDayAdmission(
  appliedDelta: number,
  batchDelta: number,
): AccountDayDecision {
  if (
    !Number.isSafeInteger(appliedDelta)
    || appliedDelta < 0
    || appliedDelta > APPLAUSE_DAILY_QUOTA_MAX_APPLIED
    || !Number.isSafeInteger(batchDelta)
    || batchDelta < 1
    || batchDelta > APPLAUSE_MAX_BATCH_DELTA
  ) return { kind: 'invalid' };
  if (appliedDelta >= APPLAUSE_DAILY_QUOTA_THRESHOLD) {
    return { kind: 'denied', appliedDelta };
  }
  const updated = appliedDelta + batchDelta;
  return updated <= APPLAUSE_DAILY_QUOTA_MAX_APPLIED
    ? { kind: 'applied', appliedDelta: updated }
    : { kind: 'invalid' };
}

/** Pure oracle for the Lua per-character soft batch-admission threshold. */
export function decideCharacterDayAdmission(
  appliedDelta: number,
  batchDelta: number,
): CharacterDayDecision {
  if (
    !Number.isSafeInteger(appliedDelta)
    || appliedDelta < 0
    || appliedDelta > APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED
    || !Number.isSafeInteger(batchDelta)
    || batchDelta < 1
    || batchDelta > APPLAUSE_MAX_BATCH_DELTA
  ) return { kind: 'invalid' };
  if (appliedDelta >= APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD) {
    return { kind: 'denied', appliedDelta };
  }
  const updated = appliedDelta + batchDelta;
  return updated <= APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED
    ? { kind: 'applied', appliedDelta: updated }
    : { kind: 'invalid' };
}

/** 1-based Lua offsets, converted to 0-based index accessors below. */
export const SOURCE_OFFSETS = {
  version: 0,
  write: 1, // Lua offset 2 → JS index 1 (bucket); current value at index 2
  delta10s: 5, // Lua offset 6 → JS index 5; current value at index 6
  delta10m: 9, // Lua offset 10 → JS index 9; current value at index 10
  delta24h: 13, // Lua offset 14 → JS index 13; current value at index 14
} as const;

export type SlidingWindow = {
  currentBucket: number;
  currentValue: number;
  previousBucket: number;
  previousValue: number;
};

export type PrepareSlidingResult =
  | { kind: 'invalid' }
  | { kind: 'denied'; retryAtMs: number; window: SlidingWindow }
  | { kind: 'allowed'; retryAtMs: number; window: SlidingWindow };

export type PeerDeltaDecision =
  | { kind: 'invalid' }
  | {
    kind: 'denied';
    /** Source state after prepare (metadata may normalize; peer counters uncharged). */
    state: number[];
    retryAtMs: number;
  }
  | {
    kind: 'allowed';
    /** Source state after prepare + commit of all three peer windows. */
    state: number[];
  };

function ceilDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function slidingAllowedAtOffset(
  currentValue: number,
  previousValue: number,
  offset: number,
  windowMs: number,
  increment: number,
  limit: number,
): boolean {
  const previousWeight = 1 - offset / windowMs;
  return currentValue + previousValue * previousWeight + increment <= limit;
}

/** Whether admission would allow `increment` at wall time `atMs` given window snapshot at `nowMs`. */
export function slidingAllowsAt(params: {
  currentValue: number;
  previousValue: number;
  nowMs: number;
  atMs: number;
  windowMs: number;
  increment: number;
  limit: number;
}): boolean {
  const initialBucket = Math.floor(params.nowMs / params.windowMs);
  const bucket = Math.floor(params.atMs / params.windowMs);
  const offset = params.atMs % params.windowMs;
  const [current, previous] = bucket === initialBucket
    ? [params.currentValue, params.previousValue]
    : bucket === initialBucket + 1
      ? [0, params.currentValue]
      : [0, 0];
  const usageNumerator = BigInt(current + params.increment) * BigInt(params.windowMs)
    + BigInt(previous) * BigInt(params.windowMs - offset);
  return usageNumerator <= BigInt(params.limit) * BigInt(params.windowMs);
}

function firstAllowedSlidingOffset(
  currentValue: number,
  previousValue: number,
  windowMs: number,
  increment: number,
  limit: number,
): number | undefined {
  if (increment > limit || currentValue + increment > limit) return undefined;
  if (previousValue === 0) return 0;
  const excess = currentValue + previousValue + increment - limit;
  if (excess <= 0) return 0;
  let offset = Math.min(
    windowMs,
    Math.max(0, Number(ceilDivide(BigInt(excess) * BigInt(windowMs), BigInt(previousValue)))),
  );
  while (
    offset < windowMs
    && !slidingAllowedAtOffset(currentValue, previousValue, offset, windowMs, increment, limit)
  ) {
    offset += 1;
  }
  while (
    offset > 0
    && slidingAllowedAtOffset(currentValue, previousValue, offset - 1, windowMs, increment, limit)
  ) {
    offset -= 1;
  }
  return offset;
}

export function slidingRetryAtMs(params: {
  currentValue: number;
  previousValue: number;
  nowMs: number;
  windowMs: number;
  increment: number;
  limit: number;
}): number | undefined {
  const { currentValue, previousValue, nowMs, windowMs, increment, limit } = params;
  const bucket = Math.floor(nowMs / windowMs);
  const bucketStart = bucket * windowMs;
  const offset = nowMs - bucketStart;
  if (slidingAllowedAtOffset(currentValue, previousValue, offset, windowMs, increment, limit)) {
    return nowMs;
  }
  const currentBucketOffset = firstAllowedSlidingOffset(
    currentValue,
    previousValue,
    windowMs,
    increment,
    limit,
  );
  if (currentBucketOffset !== undefined) {
    return bucketStart + currentBucketOffset;
  }
  const nextBucketOffset = firstAllowedSlidingOffset(
    0,
    currentValue,
    windowMs,
    increment,
    limit,
  );
  if (nextBucketOffset === undefined) return undefined;
  return bucketStart + windowMs + nextBucketOffset;
}

export function readWindow(state: readonly number[], bucketIndex: number): SlidingWindow {
  return {
    currentBucket: state[bucketIndex]!,
    currentValue: state[bucketIndex + 1]!,
    previousBucket: state[bucketIndex + 2]!,
    previousValue: state[bucketIndex + 3]!,
  };
}

export function writeWindow(state: number[], bucketIndex: number, window: SlidingWindow): void {
  state[bucketIndex] = window.currentBucket;
  state[bucketIndex + 1] = window.currentValue;
  state[bucketIndex + 2] = window.previousBucket;
  state[bucketIndex + 3] = window.previousValue;
}

/**
 * Mirrors Lua `normalize_sliding`: may rewrite bucket metadata into `state`.
 * Returns current/previous values after normalization, or invalid.
 */
export function normalizeSliding(
  state: number[],
  bucketIndex: number,
  bucket: number,
): { currentValue: number; previousValue: number } | undefined {
  let currentBucket = state[bucketIndex]!;
  let currentValue = state[bucketIndex + 1]!;
  let previousBucket = state[bucketIndex + 2]!;
  let previousValue = state[bucketIndex + 3]!;

  if (previousBucket > currentBucket || currentBucket > bucket) return undefined;

  if (currentBucket === bucket) {
    if (previousBucket !== bucket - 1) {
      previousBucket = bucket - 1;
      previousValue = 0;
    }
  } else if (currentBucket === bucket - 1) {
    previousBucket = currentBucket;
    previousValue = currentValue;
    currentBucket = bucket;
    currentValue = 0;
  } else {
    currentBucket = bucket;
    currentValue = 0;
    previousBucket = bucket - 1;
    previousValue = 0;
  }

  state[bucketIndex] = currentBucket;
  state[bucketIndex + 1] = currentValue;
  state[bucketIndex + 2] = previousBucket;
  state[bucketIndex + 3] = previousValue;
  return { currentValue, previousValue };
}

/**
 * Mirrors Lua `prepare_sliding` (formerly inspect_sliding):
 * normalizes metadata, checks admission, never charges counters.
 */
export function prepareSliding(
  state: number[],
  bucketIndex: number,
  nowMs: number,
  windowMs: number,
  increment: number,
  limit: number,
): PrepareSlidingResult {
  const bucket = Math.floor(nowMs / windowMs);
  const normalized = normalizeSliding(state, bucketIndex, bucket);
  if (!normalized) return { kind: 'invalid' };
  const retryAtMs = slidingRetryAtMs({
    currentValue: normalized.currentValue,
    previousValue: normalized.previousValue,
    nowMs,
    windowMs,
    increment,
    limit,
  });
  if (retryAtMs === undefined) return { kind: 'invalid' };
  const window = readWindow(state, bucketIndex);
  if (retryAtMs > nowMs) {
    return { kind: 'denied', retryAtMs, window };
  }
  return { kind: 'allowed', retryAtMs: nowMs, window };
}

/** Mirrors Lua `commit_sliding`. */
export function commitSliding(state: number[], bucketIndex: number, increment: number): void {
  state[bucketIndex + 1] = state[bucketIndex + 1]! + increment;
}

/** Prior-stage consume: prepare + commit on allow (no refund on later deny). */
export function consumeSliding(
  state: number[],
  bucketIndex: number,
  nowMs: number,
  windowMs: number,
  increment: number,
  limit: number,
): PrepareSlidingResult {
  const prepared = prepareSliding(state, bucketIndex, nowMs, windowMs, increment, limit);
  if (prepared.kind === 'allowed') {
    commitSliding(state, bucketIndex, increment);
  }
  return prepared;
}

export type PeerWindowSpec = {
  bucketIndex: number;
  windowMs: number;
  limit: number;
};

export const KNOWN_PEER_DELTA_WINDOWS: readonly PeerWindowSpec[] = [
  { bucketIndex: SOURCE_OFFSETS.delta10s, windowMs: 10_000, limit: 300 },
  { bucketIndex: SOURCE_OFFSETS.delta10m, windowMs: 600_000, limit: 3_000 },
  { bucketIndex: SOURCE_OFFSETS.delta24h, windowMs: 86_400_000, limit: 20_000 },
];

/**
 * Same-stage peer delta admission: prepare all peers without charging, then
 * either commit every peer or charge none.
 */
export function applyPeerDeltaStage(
  sourceState: readonly number[],
  nowMs: number,
  totalDelta: number,
  peers: readonly PeerWindowSpec[] = KNOWN_PEER_DELTA_WINDOWS,
  /** Prior-stage source-write retry (already charged) for denied_reset max. */
  sourceWriteRetryAtMs?: number,
): PeerDeltaDecision {
  if (sourceState.length !== SOURCE_STATE_LENGTH) return { kind: 'invalid' };
  const state = [...sourceState];
  const results: PrepareSlidingResult[] = [];
  for (const peer of peers) {
    results.push(prepareSliding(
      state,
      peer.bucketIndex,
      nowMs,
      peer.windowMs,
      totalDelta,
      peer.limit,
    ));
  }
  if (results.some((result) => result.kind === 'invalid')) {
    return { kind: 'invalid' };
  }
  if (results.some((result) => result.kind === 'denied')) {
    const peerRetries = results.map((result) => (
      result.kind === 'denied' || result.kind === 'allowed' ? result.retryAtMs : nowMs
    ));
    const retryAtMs = Math.max(
      sourceWriteRetryAtMs ?? nowMs,
      ...peerRetries,
    );
    return { kind: 'denied', state, retryAtMs };
  }
  for (const peer of peers) {
    commitSliding(state, peer.bucketIndex, totalDelta);
  }
  return { kind: 'allowed', state };
}

/** Build a compact 17-slot source state (mirrors Lua `new_source_state` shape). */
export function makeSourceState(params: {
  nowMs: number;
  writeCurrent?: number;
  delta10sCurrent?: number;
  delta10mCurrent?: number;
  delta24hCurrent?: number;
}): number[] {
  const bucket10s = Math.floor(params.nowMs / 10_000);
  const bucket10m = Math.floor(params.nowMs / 600_000);
  const bucket24h = Math.floor(params.nowMs / 86_400_000);
  return [
    1,
    bucket10s, params.writeCurrent ?? 0, bucket10s - 1, 0,
    bucket10s, params.delta10sCurrent ?? 0, bucket10s - 1, 0,
    bucket10m, params.delta10mCurrent ?? 0, bucket10m - 1, 0,
    bucket24h, params.delta24hCurrent ?? 0, bucket24h - 1, 0,
  ];
}

export function currentValueAt(state: readonly number[], bucketIndex: number): number {
  return state[bucketIndex + 1]!;
}

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/** Mirrors Lua `canonical_stored_count` for a single HMGET field. */
export function parseCanonicalStoredCount(value: unknown): number | undefined {
  if (value === null || value === undefined || value === false) return 0;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE) return undefined;
    return value;
  }
  if (typeof value !== 'string') return undefined;
  if (value !== '0' && !/^[1-9]\d*$/u.test(value)) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_SAFE) return undefined;
  return parsed;
}

/**
 * Mirrors Lua mid-script character count precheck (post-HMGET, pre further limiters).
 * Returns false on corrupt fields or old+delta overflow.
 */
export function precheckCharacterCountFields(
  storedFields: readonly unknown[],
  deltas: readonly number[],
): boolean {
  if (deltas.length === 0 || storedFields.length !== deltas.length * 5) return false;
  for (let pairIndex = 0; pairIndex < deltas.length; pairIndex += 1) {
    const delta = deltas[pairIndex]!;
    for (let countIndex = 0; countIndex < 5; countIndex += 1) {
      const old = parseCanonicalStoredCount(storedFields[pairIndex * 5 + countIndex]);
      if (old === undefined || old + delta > MAX_SAFE) return false;
    }
  }
  return true;
}

export type GlobalLimiterState = {
  bucket: number;
  writes: number;
  deltas: number;
};

export type PostHmgetAdmissionInput = {
  /** Source state as loaded/decoded before this request's source-write charge. */
  source: readonly number[];
  /** Global minute-bucket state after HMGET decode (missing fields → current zero). */
  global: GlobalLimiterState;
  nowMs: number;
  totalDelta: number;
  sourceWriteLimit: number;
  peerLimits?: {
    delta10s: number;
    delta10m: number;
    delta24h: number;
  };
  /** Flat character count fields from HMGET (5 per increment), in request order. */
  storedCountFields: readonly unknown[];
  deltas: readonly number[];
};

export type PostHmgetAdmissionResult =
  | {
    kind: 'failure';
    /** Count precheck failed: nothing must be persisted (source/global uncharged). */
    wouldPersist: false;
    source: number[];
    global: GlobalLimiterState;
  }
  | {
    kind: 'source-denied';
    wouldPersist: true;
    source: number[];
    global: GlobalLimiterState;
    retryAtMs: number;
  }
  | {
    kind: 'global-denied';
    wouldPersist: true;
    source: number[];
    global: GlobalLimiterState;
    retryAtMs: number;
  }
  | {
    kind: 'applied';
    wouldPersist: true;
    source: number[];
    global: GlobalLimiterState;
  };

/**
 * Executable model of the post-source-write Lua path starting at count precheck:
 * validate counts → global write → peer deltas → global delta.
 *
 * On count-precheck failure returns `wouldPersist: false` with source/global
 * matching the pre-request snapshot (source-write was only in local memory).
 */
export function simulatePostHmgetAdmission(
  input: PostHmgetAdmissionInput,
): PostHmgetAdmissionResult {
  const initialSource = [...input.source];
  const initialGlobal: GlobalLimiterState = { ...input.global };
  const peerLimits = input.peerLimits ?? {
    delta10s: 300,
    delta10m: 3_000,
    delta24h: 20_000,
  };

  // Source write is charged in memory first (prior stage); FAILURE before persist
  // discards it. Model: clone, charge write, then precheck — on failure report
  // the original uncharged snapshots.
  const workingSource = [...input.source];
  const writeResult = consumeSliding(
    workingSource,
    SOURCE_OFFSETS.write,
    input.nowMs,
    10_000,
    1,
    input.sourceWriteLimit,
  );
  if (writeResult.kind === 'invalid') {
    return {
      kind: 'failure',
      wouldPersist: false,
      source: initialSource,
      global: initialGlobal,
    };
  }
  if (writeResult.kind === 'denied') {
    // Source write deny does not persist in Lua either.
    return {
      kind: 'failure',
      wouldPersist: false,
      source: initialSource,
      global: initialGlobal,
    };
  }

  if (!precheckCharacterCountFields(input.storedCountFields, input.deltas)) {
    return {
      kind: 'failure',
      wouldPersist: false,
      source: initialSource,
      global: initialGlobal,
    };
  }

  // Global write consume (charges local global.writes).
  const global = { ...input.global };
  const currentBucket = Math.floor(input.nowMs / 60_000);
  if (global.bucket !== currentBucket) {
    global.bucket = currentBucket;
    global.writes = 0;
    global.deltas = 0;
  }
  global.writes += 1;
  if (global.writes > 2_000) {
    // Persist prior source write + global writes (global denied path).
    return {
      kind: 'global-denied',
      wouldPersist: true,
      source: workingSource,
      global,
      retryAtMs: (currentBucket + 1) * 60_000,
    };
  }

  const peers: PeerWindowSpec[] = [
    { bucketIndex: SOURCE_OFFSETS.delta10s, windowMs: 10_000, limit: peerLimits.delta10s },
    { bucketIndex: SOURCE_OFFSETS.delta10m, windowMs: 600_000, limit: peerLimits.delta10m },
    { bucketIndex: SOURCE_OFFSETS.delta24h, windowMs: 86_400_000, limit: peerLimits.delta24h },
  ];
  const sourceWriteRetry = slidingRetryAtMs({
    currentValue: currentValueAt(workingSource, SOURCE_OFFSETS.write),
    previousValue: workingSource[SOURCE_OFFSETS.write + 3]!,
    nowMs: input.nowMs,
    windowMs: 10_000,
    increment: 1,
    limit: input.sourceWriteLimit,
  });
  const peerDecision = applyPeerDeltaStage(
    workingSource,
    input.nowMs,
    input.totalDelta,
    peers,
    sourceWriteRetry ?? input.nowMs,
  );
  if (peerDecision.kind === 'invalid') {
    return {
      kind: 'failure',
      wouldPersist: false,
      source: initialSource,
      global: initialGlobal,
    };
  }
  if (peerDecision.kind === 'denied') {
    return {
      kind: 'source-denied',
      wouldPersist: true,
      source: peerDecision.state,
      global,
      retryAtMs: peerDecision.retryAtMs,
    };
  }

  global.deltas += input.totalDelta;
  if (global.deltas > 100_000) {
    return {
      kind: 'global-denied',
      wouldPersist: true,
      source: peerDecision.state,
      global,
      retryAtMs: (currentBucket + 1) * 60_000,
    };
  }

  return {
    kind: 'applied',
    wouldPersist: true,
    source: peerDecision.state,
    global,
  };
}
