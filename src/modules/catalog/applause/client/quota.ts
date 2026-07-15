import {
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
} from '@/modules/catalog/applause/domain';
import { getApplausePeriodEndMs, getBeijingPeriods } from '@/modules/catalog/applause/domain';

export const APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION = 2 as const;
export const APPLAUSE_QUOTA_STORAGE_KEY = 'daoyuan:applause-quota:v2';
export const APPLAUSE_QUOTA_CHANNEL_NAME = 'daoyuan:applause-quota:v2';

export type ApplauseQuotaState =
  | 'unknown'
  | 'provisional'
  | 'authoritative'
  | 'stale'
  | 'exhausted';

export type ApplauseQuotaValue = {
  policy: typeof APPLAUSE_QUOTA_POLICY;
  dayId: string;
  remaining: number;
  resetAtEpochMs: number;
};

export type ApplauseQuotaAuthority = ApplauseQuotaValue & {
  resetDeadlineMono: number;
  /** HTTP Date from the server response, used to reject older local authority. */
  authorityAtEpochMs?: number;
};

export type ApplauseQuotaBroadcastMessage = ApplauseQuotaValue & {
  schemaVersion: typeof APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION;
};

export type ApplauseQuotaSessionRecord = {
  schemaVersion: typeof APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION;
  sessionKey: string;
  request: {
    dayId: string;
    resetAtEpochMs: number;
    hasLocalAuthority: boolean;
  };
  localSnapshot?: ApplauseQuotaValue;
};

export type ApplauseQuotaSnapshot = {
  state: ApplauseQuotaState;
  limit: typeof APPLAUSE_DAILY_QUOTA_THRESHOLD;
  remaining: number;
  /** Remaining from this account's local authority before optimistic use. */
  baseRemaining?: number;
  pending: number;
  inFlight: number;
  dayId?: string;
  resetAtEpochMs?: number;
  hasLocalAuthority: boolean;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

function isDayId(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const end = getApplausePeriodEndMs('day', value);
  return end !== null;
}

function isRemaining(value: unknown): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= 0
    && (value as number) <= APPLAUSE_DAILY_QUOTA_THRESHOLD;
}

function parseHttpDate(value: string | null): number | null {
  if (!value || value !== value.trim()) return null;
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toUTCString() === value ? parsed : null;
}

type StructuredItem = {
  value: string;
  params: Map<string, string>;
};

type ParsedBareItem = {
  raw: string;
  nextCursor: number;
};

function splitStructuredList(value: string): string[] | null {
  const items: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === ',') {
      items.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quoted || escaped) return null;
  items.push(value.slice(start).trim());
  return items.length > 0 && items.every(Boolean) ? items : null;
}

function parseQuotedBareItem(value: string, start: number): ParsedBareItem | null {
  let cursor = start + 1;
  while (cursor < value.length) {
    const character = value[cursor];
    if (character === '"') {
      return { raw: value.slice(start, cursor + 1), nextCursor: cursor + 1 };
    }
    if (character === '\\') {
      const escaped = value[cursor + 1];
      if (escaped !== '"' && escaped !== '\\') return null;
      cursor += 2;
      continue;
    }
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    cursor += 1;
  }
  return null;
}

function parseStructuredBareItem(value: string, start: number): ParsedBareItem | null {
  if (value[start] === '"') return parseQuotedBareItem(value, start);
  let cursor = start;
  while (cursor < value.length && value[cursor] !== ';') cursor += 1;
  const raw = value.slice(start, cursor);
  if (!raw) return null;
  const valid = /^-?\d{1,15}$/.test(raw)
    || /^-?\d{1,12}\.\d{1,3}$/.test(raw)
    || /^(?:\?0|\?1)$/.test(raw)
    || /^:(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?:$/.test(raw)
    || /^(?:[A-Za-z*])[!#$%&'*+\-.^_`|~:/A-Za-z0-9]*$/.test(raw);
  return valid ? { raw, nextCursor: cursor } : null;
}

function parseStructuredItem(value: string): StructuredItem | null {
  if (!value.startsWith('"')) return null;
  let cursor = 1;
  let itemValue = '';
  let closed = false;
  while (cursor < value.length) {
    const character = value[cursor];
    if (character === '"') {
      closed = true;
      cursor += 1;
      break;
    }
    if (character === '\\') {
      const escaped = value[cursor + 1];
      if (escaped !== '"' && escaped !== '\\') return null;
      itemValue += escaped;
      cursor += 2;
      continue;
    }
    const code = character.charCodeAt(0);
    if (code < 0x20 || code > 0x7e) return null;
    itemValue += character;
    cursor += 1;
  }
  if (!closed) return null;

  const params = new Map<string, string>();
  while (cursor < value.length) {
    if (value[cursor] !== ';') return null;
    cursor += 1;
    const keyStart = cursor;
    while (cursor < value.length && /[a-z0-9_.*-]/.test(value[cursor])) cursor += 1;
    const key = value.slice(keyStart, cursor);
    if (!/^[a-z*][a-z0-9_.*-]*$/.test(key) || params.has(key)) {
      return null;
    }
    if (value[cursor] !== '=') {
      params.set(key, '?1');
      continue;
    }
    cursor += 1;
    const parameter = parseStructuredBareItem(value, cursor);
    if (!parameter) return null;
    params.set(key, parameter.raw);
    cursor = parameter.nextCursor;
  }
  return { value: itemValue, params };
}

function parseRateLimit(value: string | null): { remaining: number; resetSeconds: number } | null {
  if (!value) return null;
  const rawItems = splitStructuredList(value);
  if (!rawItems) return null;
  let target: StructuredItem | undefined;
  for (const raw of rawItems) {
    const item = parseStructuredItem(raw);
    if (!item) return null;
    if (item.value !== APPLAUSE_QUOTA_POLICY) continue;
    if (target) return null;
    target = item;
  }
  if (!target || target.params.size !== 2) return null;
  const rawRemaining = target.params.get('r');
  const rawReset = target.params.get('t');
  if (!rawRemaining || !rawReset || !/^\d+$/.test(rawRemaining) || !/^\d+$/.test(rawReset)) {
    return null;
  }
  const remaining = Number(rawRemaining);
  const resetSeconds = Number(rawReset);
  if (
    !isRemaining(remaining)
    || !Number.isSafeInteger(resetSeconds)
    || resetSeconds < 1
    || resetSeconds > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS
  ) return null;
  return { remaining, resetSeconds };
}

export function parseApplauseQuotaHeaders(
  headers: Headers,
  receivedAtMono: number,
): ApplauseQuotaAuthority | null {
  if (!Number.isFinite(receivedAtMono)) return null;
  const serverDateEpochMs = parseHttpDate(headers.get('Date'));
  const rateLimit = parseRateLimit(headers.get('RateLimit'));
  if (serverDateEpochMs === null || !rateLimit) return null;

  const dayId = getBeijingPeriods(new Date(serverDateEpochMs)).day;
  const expectedResetAt = getApplausePeriodEndMs('day', dayId);
  if (expectedResetAt === null) return null;
  const advertisedResetAt = serverDateEpochMs + rateLimit.resetSeconds * 1000;
  if (Math.abs(advertisedResetAt - expectedResetAt) > 1000) return null;
  return {
    policy: APPLAUSE_QUOTA_POLICY,
    dayId,
    remaining: rateLimit.remaining,
    resetAtEpochMs: expectedResetAt,
    resetDeadlineMono: receivedAtMono + Math.max(0, expectedResetAt - serverDateEpochMs),
    authorityAtEpochMs: serverDateEpochMs,
  };
}

export function getClientBeijingDayWindow(wallNowMs: number): {
  dayId: string;
  resetAtEpochMs: number;
} | null {
  if (!Number.isFinite(wallNowMs)) return null;
  const dayId = getBeijingPeriods(new Date(wallNowMs)).day;
  const resetAtEpochMs = getApplausePeriodEndMs('day', dayId);
  return resetAtEpochMs === null ? null : { dayId, resetAtEpochMs };
}

function parseQuotaValue(value: unknown): ApplauseQuotaValue | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'policy', 'dayId', 'remaining', 'resetAtEpochMs',
  ])) return null;
  if (
    value.policy !== APPLAUSE_QUOTA_POLICY
    || !isDayId(value.dayId)
    || !isRemaining(value.remaining)
    || typeof value.resetAtEpochMs !== 'number'
    || !Number.isSafeInteger(value.resetAtEpochMs)
  ) return null;
  const expectedReset = getApplausePeriodEndMs('day', value.dayId);
  if (expectedReset !== value.resetAtEpochMs) return null;
  return {
    policy: APPLAUSE_QUOTA_POLICY,
    dayId: value.dayId,
    remaining: value.remaining,
    resetAtEpochMs: value.resetAtEpochMs,
  };
}

export function parseApplauseQuotaSessionRecord(
  raw: string | null,
  wallNowMs: number,
): ApplauseQuotaSessionRecord | null {
  if (!raw || !Number.isFinite(wallNowMs)) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(value)) return null;
  const allowedKeys = value.localSnapshot === undefined
    ? ['schemaVersion', 'sessionKey', 'request']
    : ['schemaVersion', 'sessionKey', 'request', 'localSnapshot'];
  if (!hasExactKeys(value, allowedKeys) || value.schemaVersion !== APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION) {
    return null;
  }
  if (typeof value.sessionKey !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/u.test(value.sessionKey)) {
    return null;
  }
  if (!isPlainObject(value.request) || !hasExactKeys(value.request, [
    'dayId', 'resetAtEpochMs', 'hasLocalAuthority',
  ])) return null;
  const request = value.request;
  if (
    !isDayId(request.dayId)
    || typeof request.resetAtEpochMs !== 'number'
    || !Number.isSafeInteger(request.resetAtEpochMs)
    || request.resetAtEpochMs <= wallNowMs
    || request.resetAtEpochMs !== getApplausePeriodEndMs('day', request.dayId)
    || typeof request.hasLocalAuthority !== 'boolean'
  ) return null;

  const localSnapshot = value.localSnapshot === undefined
    ? undefined
    : parseQuotaValue(value.localSnapshot);
  if (
    request.hasLocalAuthority !== Boolean(localSnapshot)
    || (localSnapshot && (
      localSnapshot.dayId !== request.dayId
      || localSnapshot.resetAtEpochMs !== request.resetAtEpochMs
    ))
  ) return null;
  return {
    schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
    sessionKey: value.sessionKey,
    request: {
      dayId: request.dayId,
      resetAtEpochMs: request.resetAtEpochMs,
      hasLocalAuthority: request.hasLocalAuthority,
    },
    ...(localSnapshot ? { localSnapshot } : {}),
  };
}

export function parseApplauseQuotaBroadcastMessage(
  value: unknown,
): ApplauseQuotaBroadcastMessage | null {
  if (!isPlainObject(value) || !hasExactKeys(value, [
    'schemaVersion', 'policy', 'dayId', 'remaining', 'resetAtEpochMs',
  ]) || value.schemaVersion !== APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION) return null;
  const parsed = parseQuotaValue({
    policy: value.policy,
    dayId: value.dayId,
    remaining: value.remaining,
    resetAtEpochMs: value.resetAtEpochMs,
  });
  return parsed ? {
    schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
    ...parsed,
  } : null;
}

export function quotaAuthorityToValue(authority: ApplauseQuotaAuthority): ApplauseQuotaValue {
  return {
    policy: authority.policy,
    dayId: authority.dayId,
    remaining: authority.remaining,
    resetAtEpochMs: authority.resetAtEpochMs,
  };
}
